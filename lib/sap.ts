import 'server-only'
import { pool, query, queryOne } from '@/lib/db'
import { garantirMateriais, normalizarCodigo } from '@/lib/materiais'

/**
 * Saldo do SAP dentro do app: a pessoa sobe o relatório de estoque (Excel/CSV), o app guarda a foto mais recente
 * por código (sap_estoque) e copia o saldo para os materiais do catálogo com o mesmo código, para comparar com a contagem.
 */

export type LinhaSap = { codigo: string; descricao: string | null; unidade: string | null; quantidade: number; deposito: string | null }

/** completo = o relatório é o estoque inteiro (o que não veio sai da foto); senão só atualiza os códigos que vieram. */
export async function importarSaldoSap(linhas: LinhaSap[], completo: boolean, por: string, arquivo: string) {
  await garantirMateriais()
  // Soma por código (o relatório pode ter uma linha por depósito).
  const porCodigo = new Map<string, { codigo: string; descricao: string | null; unidade: string | null; quantidade: number; depositos: Set<string> }>()
  for (const l of linhas) {
    const codigo = normalizarCodigo(l.codigo)
    if (!codigo || !Number.isFinite(l.quantidade)) continue
    const atual = porCodigo.get(codigo) ?? { codigo, descricao: null, unidade: null, quantidade: 0, depositos: new Set<string>() }
    atual.quantidade += l.quantidade
    atual.descricao ??= l.descricao?.trim() || null
    atual.unidade ??= l.unidade?.trim() || null
    if (l.deposito?.trim()) atual.depositos.add(l.deposito.trim())
    porCodigo.set(codigo, atual)
  }
  const itens = [...porCodigo.values()].map((i) => ({ ...i, depositos: [...i.depositos].join(', ') || null }))
  if (!itens.length) throw new Error('Nenhuma linha com código e quantidade.')

  const cliente = await pool().connect()
  try {
    await cliente.query('begin')
    if (completo) await cliente.query('delete from sap_estoque')
    await cliente.query(
      `insert into sap_estoque (codigo, descricao, unidade, quantidade, depositos, importado_em, importado_por, arquivo)
       select codigo, descricao, unidade, quantidade, depositos, now(), $2, $3
         from json_to_recordset($1::json) as x(codigo text, descricao text, unidade text, quantidade numeric, depositos text)
       on conflict (codigo) do update set descricao = excluded.descricao, unidade = excluded.unidade, quantidade = excluded.quantidade,
              depositos = excluded.depositos, importado_em = excluded.importado_em, importado_por = excluded.importado_por, arquivo = excluded.arquivo`,
      [JSON.stringify(itens), por, arquivo],
    )
    const atualizados = await cliente.query(
      `update materiais m set saldo_sap = s.quantidade, saldo_sap_em = s.importado_em
         from sap_estoque s where s.codigo = m.codigo_sap and m.saldo_sap is distinct from s.quantidade`,
    )
    // Relatório completo: código do catálogo que não veio no relatório não tem saldo no SAP.
    if (completo) {
      await cliente.query(
        `update materiais m set saldo_sap = 0, saldo_sap_em = now()
          where m.codigo_sap is not null and m.saldo_sap is distinct from 0
            and not exists (select 1 from sap_estoque s where s.codigo = m.codigo_sap)`,
      )
    }
    await cliente.query('commit')
    return { codigos: itens.length, linhas: linhas.length, materiaisAtualizados: atualizados.rowCount ?? 0 }
  } catch (erro) {
    await cliente.query('rollback').catch(() => {})
    throw erro
  } finally {
    cliente.release()
  }
}

export type ItemConferencia = {
  codigo: string
  nome: string | null
  unidade: string | null
  contado: string | null
  sap: string | null
  material_id: number | null
  cadastros: number
}

/**
 * Conferência por código: catálogo (soma da contagem dos cadastros com o código) × foto do SAP.
 * bate / diverge / no SAP e ninguém contou / contado com código que não veio no relatório; e contado sem código.
 */
export async function conferenciaSap() {
  await garantirMateriais()
  const itens = await query<ItemConferencia>(
    `with cat as (
       select codigo_sap as codigo, sum(quantidade_contada) as contado, count(*)::int as cadastros, min(id) as material_id,
              (array_agg(nome order by (quantidade_contada is null), id))[1] as nome, (array_agg(unidade order by id))[1] as unidade
         from materiais where ativo and codigo_sap is not null group by codigo_sap
     )
     select coalesce(c.codigo, s.codigo) as codigo, coalesce(c.nome, s.descricao) as nome, coalesce(s.unidade, c.unidade) as unidade,
            c.contado, s.quantidade as sap, c.material_id, coalesce(c.cadastros, 0) as cadastros
       from cat c full join sap_estoque s on s.codigo = c.codigo
      order by coalesce(c.nome, s.descricao) nulls last`,
  )
  const semCodigo = await queryOne<{ n: number }>(
    'select count(*)::int as n from materiais where ativo and codigo_sap is null and quantidade_contada is not null',
  )
  const ultima = await queryOne<{ em: string | null; por: string | null; arquivo: string | null; codigos: number }>(
    `select max(importado_em) as em, (array_agg(importado_por order by importado_em desc))[1] as por,
            (array_agg(arquivo order by importado_em desc))[1] as arquivo, count(*)::int as codigos from sap_estoque`,
  )
  const num = (v: string | null) => (v == null ? null : Number(v))
  const grupos = {
    diverge: [] as ItemConferencia[],
    semContagem: [] as ItemConferencia[],
    foraDoRelatorio: [] as ItemConferencia[],
    bate: [] as ItemConferencia[],
  }
  for (const i of itens) {
    const contado = num(i.contado)
    const sap = num(i.sap)
    if (sap == null) {
      if (contado != null) grupos.foraDoRelatorio.push(i)
    } else if (contado == null) grupos.semContagem.push(i)
    else if (contado === sap) grupos.bate.push(i)
    else grupos.diverge.push(i)
  }
  return { grupos, contadosSemCodigo: semCodigo?.n ?? 0, ultima: ultima?.codigos ? ultima : null }
}
