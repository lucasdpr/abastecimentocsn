import { pool, query } from '@/lib/db'
import { garantirMateriais, normalizarCodigo } from '@/lib/materiais'
import type { LinhaLevantamento } from '@/lib/leitura-levantamento'

export type MaterialLevantamento = {
  id: number
  nome: string | null
  onde_usa: string | null
  area: string
  status: string
  unidade: string | null
  quantidade_contada: string | null
  codigo_sap: string | null
  localizacao: string | null
}

/** Materiais para a planilha: por padrão só os que estão sem código SAP ou sem prateleira (fora o quartinho). */
export async function listarLevantamento(todos: boolean) {
  await garantirMateriais()
  return query<MaterialLevantamento>(
    `select id, nome, onde_usa, area, status, unidade, quantidade_contada, codigo_sap, localizacao
       from materiais
      where ativo and area not in ('quartinho', 'jato') ${todos ? '' : 'and (codigo_sap is null or localizacao is null)'}
      order by area, nome nulls last, id`,
  )
}

export type Mudanca = { id: number; nome: string | null; campo: 'Código SAP' | 'Prateleira' | 'Contado'; de: string | null; para: string }
export type Conferencia = { mudancas: Mudanca[]; avisos: string[]; naoEncontrados: number }

type Atual = { id: number; nome: string | null; codigo_sap: string | null; localizacao: string | null; quantidade_contada: string | null }

const rotulo = (m: { id: number; nome: string | null }) => `#${m.id} ${m.nome ?? '(sem nome)'}`

/**
 * Compara a planilha preenchida com o banco. Célula vazia não apaga nada: só entra o que foi preenchido e mudou.
 * Código que já é de outro material (ou repetido na planilha) não é gravado: vira aviso para juntar os cadastros.
 */
export async function conferirLevantamento(linhas: LinhaLevantamento[]): Promise<Conferencia> {
  await garantirMateriais()
  const ids = [...new Set(linhas.map((l) => l.id))]
  const atuais = new Map(
    (await query<Atual>('select id, nome, codigo_sap, localizacao, quantidade_contada from materiais where ativo and id = any($1::int[])', [ids])).map((m) => [
      m.id,
      m,
    ]),
  )
  const codigos = [...new Set(linhas.map((l) => normalizarCodigo(l.codigo)).filter(Boolean))] as string[]
  const donos = new Map<string, Atual[]>()
  for (const m of await query<Atual>(
    'select id, nome, codigo_sap, localizacao, quantidade_contada from materiais where ativo and codigo_sap = any($1::text[])',
    [codigos],
  ))
    donos.set(m.codigo_sap!, [...(donos.get(m.codigo_sap!) ?? []), m])
  const naPlanilha = new Map<string, Set<number>>()
  for (const l of linhas) {
    const c = normalizarCodigo(l.codigo)
    if (c) naPlanilha.set(c, (naPlanilha.get(c) ?? new Set()).add(l.id))
  }

  const mudancas: Mudanca[] = []
  const avisos: string[] = []
  let naoEncontrados = 0
  const vistos = new Set<number>()
  const repetidosAvisados = new Set<string>()
  for (const l of linhas) {
    if (vistos.has(l.id)) continue
    vistos.add(l.id)
    const m = atuais.get(l.id)
    if (!m) {
      naoEncontrados++
      continue
    }
    const codigo = normalizarCodigo(l.codigo)
    if (codigo && codigo !== m.codigo_sap) {
      const outros = (donos.get(codigo) ?? []).filter((o) => o.id !== m.id)
      const repetidos = [...(naPlanilha.get(codigo) ?? [])].filter((id) => id !== m.id)
      if (outros.length)
        avisos.push(`Código ${codigo} em ${rotulo(m)} já é de ${outros.map(rotulo).join(', ')}: não gravei. Se for o mesmo material, me avise para juntar.`)
      else if (repetidos.length) {
        if (!repetidosAvisados.has(codigo))
          avisos.push(`Código ${codigo} aparece em ${rotulo(m)} e em #${repetidos.join(', #')} na planilha: não gravei em nenhum.`)
        repetidosAvisados.add(codigo)
      } else mudancas.push({ id: m.id, nome: m.nome, campo: 'Código SAP', de: m.codigo_sap, para: codigo })
    }
    if (l.prateleira && l.prateleira !== m.localizacao) mudancas.push({ id: m.id, nome: m.nome, campo: 'Prateleira', de: m.localizacao, para: l.prateleira })
    if (l.quantidade != null && (m.quantidade_contada == null || Number(m.quantidade_contada) !== l.quantidade))
      mudancas.push({ id: m.id, nome: m.nome, campo: 'Contado', de: m.quantidade_contada, para: String(l.quantidade) })
  }
  return { mudancas, avisos, naoEncontrados }
}

/** Grava as mudanças conferidas numa transação e puxa o saldo do SAP para quem ganhou código. */
export async function aplicarLevantamento(linhas: LinhaLevantamento[], por: string, arquivo: string) {
  const { mudancas, avisos, naoEncontrados } = await conferirLevantamento(linhas)
  const porMaterial = new Map<number, { codigo?: string; prateleira?: string; quantidade?: number }>()
  for (const m of mudancas) {
    const d = porMaterial.get(m.id) ?? {}
    if (m.campo === 'Código SAP') d.codigo = m.para
    if (m.campo === 'Prateleira') d.prateleira = m.para
    if (m.campo === 'Contado') d.quantidade = Number(m.para)
    porMaterial.set(m.id, d)
  }
  const itens = [...porMaterial].map(([id, d]) => ({ id, ...d }))
  if (!itens.length) return { mudancas: 0, materiais: 0, avisos, naoEncontrados }
  const nota = `Levantamento (${arquivo}) por ${por} em ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`
  const cliente = await pool().connect()
  try {
    await cliente.query('begin')
    await cliente.query(
      `update materiais m set codigo_sap = coalesce(x.codigo, m.codigo_sap), localizacao = coalesce(x.prateleira, m.localizacao),
              quantidade_contada = coalesce(x.quantidade, m.quantidade_contada),
              observacao = concat_ws(' | ', nullif(m.observacao, ''), $2::text), atualizado_em = now()
         from json_to_recordset($1::json) as x(id int, codigo text, prateleira text, quantidade numeric)
        where m.id = x.id`,
      [JSON.stringify(itens), nota],
    )
    await cliente.query(
      `update materiais m set saldo_sap = s.quantidade, saldo_sap_em = s.importado_em
         from sap_estoque s where s.codigo = m.codigo_sap and m.id = any($1::int[])`,
      [itens.map((i) => i.id)],
    )
    await cliente.query('commit')
  } catch (erro) {
    await cliente.query('rollback')
    throw erro
  } finally {
    cliente.release()
  }
  return { mudancas: mudancas.length, materiais: itens.length, avisos, naoEncontrados }
}
