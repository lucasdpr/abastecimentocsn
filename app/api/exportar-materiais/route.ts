import ExcelJS from 'exceljs'
import { NextResponse } from 'next/server'
import { estoqueFixo, pode, usuarioAtual } from '@/lib/auth'
import { query } from '@/lib/db'
import { historicoConsumo, type FiltroHistorico } from '@/lib/consumo'
import { estoqueDe } from '@/lib/estoques'
import { AREAS_MATERIAL, garantirMateriais, STATUS_MATERIAL } from '@/lib/materiais'

export const maxDuration = 60

type Coluna = { titulo: string; campo: string; largura?: number; formato?: string }
type Aba = { nome: string; colunas: Coluna[]; linhas: Record<string, unknown>[] }

const DATA_HORA = 'dd/mm/yyyy hh:mm'
// O Excel não guarda fuso: grava a hora do relógio de Brasília (senão sai em UTC, 3 h adiantada).
const PARTES_BRASILIA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
function horaBrasilia(v: unknown) {
  if (v == null || v === '') return v
  const d = new Date(v as string)
  if (Number.isNaN(d.getTime())) return v
  const p = Object.fromEntries(PARTES_BRASILIA.formatToParts(d).map((x) => [x.type, Number(x.value)]))
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second))
}
const rotuloArea = (a: unknown) => AREAS_MATERIAL[a as keyof typeof AREAS_MATERIAL] ?? a
const rotuloStatus = (s: unknown) => STATUS_MATERIAL[s as keyof typeof STATUS_MATERIAL] ?? s
const numeros = (l: Record<string, unknown>, campos: string[]) => {
  for (const c of campos) if (l[c] != null) l[c] = Number(l[c])
  return l
}

async function abasCatalogo(): Promise<Aba[]> {
  const materiais = await query(
    `select m.id, m.codigo_sap, m.nome, m.area, m.status, m.onde_usa, m.unidade, m.quantidade_contada, m.estoque_minimo, m.estoque_maximo,
            m.saldo, m.codigo_barras, m.observacao, m.atualizado_em,
            (select count(*)::int from material_identificacoes i where i.material_id = m.id and not i.nao_sei) as respostas,
            (select count(*)::int from material_identificacoes i where i.material_id = m.id and i.nao_sei) as nao_sei
       from materiais m where m.ativo order by m.area, m.status, m.nome nulls last, m.id`,
  )
  const respostas = await query(
    `select i.material_id, m.nome as material, i.nome, i.codigo_sap, i.onde_usa, i.quantidade, i.unidade, i.observacao,
            case when i.nao_sei then 'Sim' else '' end as nao_sei, case when i.escolhida then 'Sim' else '' end as escolhida, i.por, i.em
       from material_identificacoes i join materiais m on m.id = i.material_id order by i.material_id, i.em`,
  )
  return [
    {
      nome: 'Materiais',
      colunas: [
        { titulo: 'ID', campo: 'id', largura: 8 },
        { titulo: 'Código SAP', campo: 'codigo_sap', largura: 14 },
        { titulo: 'Nome', campo: 'nome', largura: 40 },
        { titulo: 'Área', campo: 'area', largura: 16 },
        { titulo: 'Situação', campo: 'status', largura: 26 },
        { titulo: 'Onde usa', campo: 'onde_usa', largura: 30 },
        { titulo: 'Unidade', campo: 'unidade', largura: 10 },
        { titulo: 'Qtd contada', campo: 'quantidade_contada', largura: 12 },
        { titulo: 'Mínimo', campo: 'estoque_minimo', largura: 10 },
        { titulo: 'Máximo', campo: 'estoque_maximo', largura: 10 },
        { titulo: 'Saldo no app (consumo)', campo: 'saldo', largura: 14 },
        { titulo: 'Código de barras', campo: 'codigo_barras', largura: 16 },
        { titulo: 'Respostas', campo: 'respostas', largura: 10 },
        { titulo: '"Não sei"', campo: 'nao_sei', largura: 10 },
        { titulo: 'Observação', campo: 'observacao', largura: 30 },
        { titulo: 'Atualizado em', campo: 'atualizado_em', largura: 16, formato: DATA_HORA },
      ],
      linhas: materiais.map((l) =>
        numeros({ ...l, area: rotuloArea(l.area), status: rotuloStatus(l.status) }, ['quantidade_contada', 'estoque_minimo', 'estoque_maximo', 'saldo']),
      ),
    },
    {
      nome: 'Respostas',
      colunas: [
        { titulo: 'ID do material', campo: 'material_id', largura: 10 },
        { titulo: 'Material (catálogo)', campo: 'material', largura: 34 },
        { titulo: 'Resposta: nome', campo: 'nome', largura: 34 },
        { titulo: 'Resposta: código SAP', campo: 'codigo_sap', largura: 16 },
        { titulo: 'Onde usa', campo: 'onde_usa', largura: 28 },
        { titulo: 'Quantidade', campo: 'quantidade', largura: 10 },
        { titulo: 'Unidade', campo: 'unidade', largura: 10 },
        { titulo: 'Observação', campo: 'observacao', largura: 28 },
        { titulo: 'Não sei', campo: 'nao_sei', largura: 9 },
        { titulo: 'Escolhida', campo: 'escolhida', largura: 10 },
        { titulo: 'Quem', campo: 'por', largura: 30 },
        { titulo: 'Quando', campo: 'em', largura: 16, formato: DATA_HORA },
      ],
      linhas: respostas.map((l) => numeros(l, ['quantidade'])),
    },
  ]
}

async function abasConsumo(filtro: FiltroHistorico): Promise<Aba[]> {
  const produtos = await query(
    `select m.nome, m.codigo_barras, m.codigo_sap, m.unidade, m.saldo, m.estoque_minimo, m.estoque_maximo,
            case when m.estoque_minimo is not null and m.saldo <= m.estoque_minimo then 'Comprar' else '' end as situacao
       from materiais m where m.area = $1 and m.ativo order by m.nome nulls last, m.id`,
    [filtro.estoque ?? 'quartinho'],
  )
  // Mesmos filtros da tela de histórico (sem limite de linhas).
  const { linhas: movimentos } = await historicoConsumo(filtro, 0)
  const TIPOS: Record<string, string> = { baixa: 'Retirada', reposicao: 'Reposição', ajuste: 'Correção' }
  return [
    {
      nome: 'Produtos',
      colunas: [
        { titulo: 'Produto', campo: 'nome', largura: 36 },
        { titulo: 'Código de barras', campo: 'codigo_barras', largura: 16 },
        { titulo: 'Código SAP', campo: 'codigo_sap', largura: 14 },
        { titulo: 'Unidade', campo: 'unidade', largura: 10 },
        { titulo: 'Tem', campo: 'saldo', largura: 10 },
        { titulo: 'Mínimo', campo: 'estoque_minimo', largura: 10 },
        { titulo: 'Máximo', campo: 'estoque_maximo', largura: 10 },
        { titulo: 'Situação', campo: 'situacao', largura: 10 },
      ],
      linhas: produtos.map((l) => numeros(l, ['saldo', 'estoque_minimo', 'estoque_maximo'])),
    },
    {
      nome: 'Movimentos',
      colunas: [
        { titulo: 'Quando', campo: 'em', largura: 16, formato: DATA_HORA },
        { titulo: 'Produto', campo: 'nome', largura: 36 },
        { titulo: 'Código SAP', campo: 'codigo_sap', largura: 12 },
        { titulo: 'Tipo', campo: 'tipo', largura: 11 },
        { titulo: 'Quantidade', campo: 'delta', largura: 11 },
        { titulo: 'Unidade', campo: 'unidade', largura: 9 },
        { titulo: 'Ficou', campo: 'saldo', largura: 10 },
        { titulo: 'Matrícula', campo: 'matricula', largura: 12 },
        { titulo: 'Quem retirou / trouxe', campo: 'pessoa', largura: 28 },
        { titulo: 'Gerência', campo: 'gerencia', largura: 11 },
        { titulo: 'Registrado por', campo: 'por', largura: 30 },
        { titulo: 'Desfeito', campo: 'desfeito', largura: 9 },
      ],
      linhas: movimentos.map((l) => numeros({ ...l, tipo: TIPOS[String(l.tipo)] ?? l.tipo, desfeito: l.desfeito ? 'Sim' : '' }, ['delta', 'saldo'])),
    },
  ]
}

/** Planilha do catálogo de materiais (?tipo=catalogo) ou do consumo (?tipo=consumo&estoque=quartinho|jato). */
export async function GET(request: Request) {
  const usuario = await usuarioAtual()
  if (!usuario) return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 })
  const sp = new URL(request.url).searchParams
  const tipo = sp.get('tipo') === 'consumo' ? 'consumo' : 'catalogo'
  const fixo = estoqueFixo(usuario)
  if (!pode.verGestao(usuario) && !(fixo && tipo === 'consumo')) return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 })
  const filtro: FiltroHistorico = {
    estoque: fixo ?? estoqueDe(sp.get('estoque')),
    de: sp.get('de') ?? undefined,
    ate: sp.get('ate') ?? undefined,
    busca: sp.get('busca') ?? undefined,
    pessoa: sp.get('pessoa') ?? undefined,
    gerencia: sp.get('gerencia') ?? undefined,
    tipo: sp.get('mov') ?? undefined,
  }
  await garantirMateriais()
  const abas = tipo === 'consumo' ? await abasConsumo(filtro) : await abasCatalogo()

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Central de Abastecimento'
  for (const aba of abas) {
    const ws = wb.addWorksheet(aba.nome, { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.columns = aba.colunas.map((c) => ({ header: c.titulo, key: c.campo, width: c.largura ?? 14, style: c.formato ? { numFmt: c.formato } : undefined }))
    const datas = aba.colunas.filter((c) => c.formato === DATA_HORA).map((c) => c.campo)
    for (const l of aba.linhas) ws.addRow(datas.length ? { ...l, ...Object.fromEntries(datas.map((c) => [c, horaBrasilia(l[c])])) } : l)
    ws.getRow(1).font = { bold: true }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: aba.colunas.length } }
  }
  const buffer = await wb.xlsx.writeBuffer()
  const nome = `${tipo === 'consumo' ? `consumo-${filtro.estoque}` : 'catalogo-materiais'}-${new Date().toISOString().slice(0, 10)}`
  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${nome}.xlsx"`,
      'cache-control': 'no-store',
    },
  })
}
