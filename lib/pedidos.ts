import 'server-only'
import { pool, query, queryOne } from '@/lib/db'
import { garantirMateriais, normalizarCodigo } from '@/lib/materiais'
import { numeroSolicitacao, type LinhaReserva } from '@/lib/leitura-sap'

/**
 * Pedido de material (SOL-0001): a pessoa pede no app, a Érica cria a reserva no SAP com o número do pedido no texto
 * da reserva, e o robô (MB24) traz a reserva de volta. O app liga reserva e pedido pelo número e acompanha:
 * aberta → reservada (reserva criada) → retirada (RGF com X em todos os itens) ou cancelada (reserva eliminada).
 */

export const STATUS_PEDIDO = {
  aberta: 'Aguardando reserva',
  reservada: 'Reserva criada',
  retirada: 'Retirado',
  cancelada: 'Cancelado',
} as const
export type StatusPedido = keyof typeof STATUS_PEDIDO

export const numeroSol = (id: number) => `SOL-${String(id).padStart(4, '0')}`

export type ItemPedido = { material_id: number | null; codigo_sap: string | null; descricao: string; quantidade: number; unidade: string | null }

export async function criarPedido(d: { destino: string | null; observacao: string | null; itens: ItemPedido[] }, usuario: { id: number; nome: string }) {
  await garantirMateriais()
  const itens = d.itens
    .map((i) => ({ ...i, descricao: i.descricao.trim(), codigo_sap: normalizarCodigo(i.codigo_sap), unidade: i.unidade?.trim() || null }))
    .filter((i) => i.descricao && Number.isFinite(i.quantidade) && i.quantidade > 0)
  if (!itens.length) throw new Error('Coloque pelo menos um item com quantidade.')
  if (itens.length > 50) throw new Error('No máximo 50 itens por pedido.')
  const cliente = await pool().connect()
  try {
    await cliente.query('begin')
    const { rows } = await cliente.query<{ id: number }>(
      'insert into solicitacoes (usuario_id, solicitante, destino, observacao) values ($1, $2, $3, $4) returning id',
      [usuario.id, usuario.nome, d.destino?.trim() || null, d.observacao?.trim() || null],
    )
    const id = rows[0].id
    await cliente.query(
      `insert into solicitacao_itens (solicitacao_id, material_id, codigo_sap, descricao, quantidade, unidade)
       select $1, material_id, codigo_sap, descricao, quantidade, unidade
         from json_to_recordset($2::json) as x(material_id int, codigo_sap text, descricao text, quantidade numeric, unidade text)`,
      [id, JSON.stringify(itens)],
    )
    await cliente.query('commit')
    return id
  } catch (erro) {
    await cliente.query('rollback').catch(() => {})
    throw erro
  } finally {
    cliente.release()
  }
}

export type LinhaPedido = {
  id: number
  usuario_id: number | null
  solicitante: string
  destino: string | null
  status: StatusPedido
  reserva: string | null
  criado_em: string
  atualizado_em: string
  itens: number
  resumo: string | null
}

/** Todos os pedidos (abastecimento) ou só os da pessoa. Abertos primeiro. */
export async function listarPedidos({ usuarioId, status }: { usuarioId?: number; status?: string }) {
  await garantirMateriais()
  const params: unknown[] = []
  const where: string[] = []
  if (usuarioId) {
    params.push(usuarioId)
    where.push(`s.usuario_id = $${params.length}`)
  }
  if (status && status in STATUS_PEDIDO) {
    params.push(status)
    where.push(`s.status = $${params.length}`)
  }
  return query<LinhaPedido>(
    `select s.id, s.usuario_id, s.solicitante, s.destino, s.status, s.reserva, s.criado_em, s.atualizado_em,
            (select count(*)::int from solicitacao_itens i where i.solicitacao_id = s.id) as itens,
            (select string_agg(i.descricao, ', ' order by i.id) from (select descricao, id from solicitacao_itens where solicitacao_id = s.id order by id limit 3) i) as resumo
       from solicitacoes s ${where.length ? `where ${where.join(' and ')}` : ''}
      order by (s.status = 'aberta') desc, (s.status = 'reservada') desc, s.criado_em desc
      limit 200`,
    params,
  )
}

export type DetalhePedido = {
  id: number
  usuario_id: number | null
  solicitante: string
  destino: string | null
  observacao: string | null
  status: StatusPedido
  reserva: string | null
  motivo_cancelamento: string | null
  criado_em: string
  atualizado_em: string
}

export async function detalhePedido(id: number) {
  await garantirMateriais()
  const pedido = await queryOne<DetalhePedido>('select * from solicitacoes where id = $1', [id])
  if (!pedido) return null
  const [itens, reservas] = await Promise.all([
    query<{
      id: number
      material_id: number | null
      codigo_sap: string | null
      descricao: string
      quantidade: string
      unidade: string | null
      saldo_sap: string | null
    }>(
      `select i.id, i.material_id, i.codigo_sap, i.descricao, i.quantidade, i.unidade, s.quantidade as saldo_sap
         from solicitacao_itens i left join sap_estoque s on s.codigo = i.codigo_sap where i.solicitacao_id = $1 order by i.id`,
      [id],
    ),
    query<{
      reserva: string
      item: number
      codigo: string | null
      descricao: string | null
      quantidade: string | null
      unidade: string | null
      data_necessidade: string | null
      eliminado: boolean
      baixado: boolean
      atualizado_em: string
    }>(
      `select reserva, item, codigo, descricao, quantidade, unidade, data_necessidade, eliminado, baixado, atualizado_em
         from sap_reservas where solicitacao = $1 order by reserva, item`,
      [id],
    ),
  ])
  return { pedido, itens, reservas }
}

/** Ações do abastecimento sem o robô: digitar a reserva, dar como retirado, cancelar. */
export async function atualizarPedido(id: number, acao: 'reserva' | 'retirada' | 'cancelar' | 'reabrir', valor?: string | null) {
  await garantirMateriais()
  if (acao === 'reserva') {
    const reserva = (valor ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '')
    if (!reserva) throw new Error('Digite o número da reserva.')
    await query(`update solicitacoes set reserva = $2, status = 'reservada', atualizado_em = now() where id = $1 and status in ('aberta', 'reservada')`, [
      id,
      reserva,
    ])
  } else if (acao === 'retirada') {
    await query(`update solicitacoes set status = 'retirada', atualizado_em = now() where id = $1 and status in ('aberta', 'reservada')`, [id])
  } else if (acao === 'cancelar') {
    await query(
      `update solicitacoes set status = 'cancelada', motivo_cancelamento = $2, atualizado_em = now() where id = $1 and status in ('aberta', 'reservada')`,
      [id, valor?.trim() || null],
    )
  } else {
    await query(
      `update solicitacoes set status = case when reserva is null then 'aberta' else 'reservada' end, motivo_cancelamento = null, atualizado_em = now()
                  where id = $1 and status in ('cancelada', 'retirada')`,
      [id],
    )
  }
}

/**
 * Reservas da MB24 trazidas pelo robô. Guarda/atualiza cada item, liga ao pedido pelo "SOL-0001" do texto e
 * recalcula a situação dos pedidos ligados. Devolve os pedidos que mudaram (para avisar quem pediu).
 */
export async function importarReservas(linhas: LinhaReserva[]) {
  await garantirMateriais()
  const itens = linhas.map((l) => ({
    reserva: l.reserva,
    item: l.item,
    codigo: normalizarCodigo(l.codigo),
    descricao: l.descricao,
    quantidade: l.quantidade,
    quantidade_retirada: l.quantidadeRetirada,
    unidade: l.unidade,
    data_necessidade: l.dataNecessidade,
    texto: l.texto,
    recebedor: l.recebedor,
    ordem: l.ordem,
    centro_custo: l.centroCusto,
    eliminado: l.eliminado,
    baixado: l.baixado,
    solicitacao: numeroSolicitacao(l.texto),
  }))
  if (!itens.length) throw new Error('Nenhuma reserva na planilha.')
  // O texto da reserva pode vir só num item: o número do pedido vale para a reserva toda.
  const solPorReserva = new Map<string, number>()
  for (const i of itens) if (i.solicitacao) solPorReserva.set(i.reserva, i.solicitacao)
  for (const i of itens) i.solicitacao ??= solPorReserva.get(i.reserva) ?? null

  await query(
    `insert into sap_reservas (reserva, item, codigo, descricao, quantidade, quantidade_retirada, unidade, data_necessidade, texto, recebedor,
                               ordem, centro_custo, eliminado, baixado, solicitacao, atualizado_em)
     select reserva, item, codigo, descricao, quantidade, quantidade_retirada, unidade, data_necessidade, texto, recebedor, ordem, centro_custo,
            eliminado, baixado, solicitacao, now()
       from json_to_recordset($1::json) as x(reserva text, item int, codigo text, descricao text, quantidade numeric, quantidade_retirada numeric,
            unidade text, data_necessidade date, texto text, recebedor text, ordem text, centro_custo text, eliminado boolean, baixado boolean, solicitacao int)
     on conflict (reserva, item) do update set codigo = excluded.codigo, descricao = excluded.descricao, quantidade = excluded.quantidade,
            quantidade_retirada = excluded.quantidade_retirada, unidade = excluded.unidade, data_necessidade = excluded.data_necessidade,
            texto = coalesce(excluded.texto, sap_reservas.texto), recebedor = excluded.recebedor, ordem = excluded.ordem,
            centro_custo = excluded.centro_custo, eliminado = excluded.eliminado, baixado = excluded.baixado,
            solicitacao = coalesce(excluded.solicitacao, sap_reservas.solicitacao), atualizado_em = now()`,
    [JSON.stringify(itens)],
  )
  // Situação de cada pedido ligado: todos os itens eliminados = cancelado; todos os vivos baixados = retirado; senão reservado.
  const mudaram = await query<{ id: number; usuario_id: number | null; status: StatusPedido; reserva: string | null }>(
    `with r as (
       select solicitacao as id, string_agg(distinct reserva, ', ') as reservas,
              bool_and(eliminado) as todos_eliminados, bool_and(baixado or eliminado) as todos_baixados
         from sap_reservas where solicitacao is not null group by solicitacao
     ), novo as (
       select s.id, r.reservas,
              case when r.todos_eliminados then 'cancelada' when r.todos_baixados then 'retirada' else 'reservada' end as status
         from solicitacoes s join r on r.id = s.id
        where s.status in ('aberta', 'reservada')
     )
     update solicitacoes s set status = n.status, reserva = n.reservas, atualizado_em = now(),
            motivo_cancelamento = case when n.status = 'cancelada' then 'Reserva eliminada no SAP' else s.motivo_cancelamento end
       from novo n where n.id = s.id and (s.status is distinct from n.status or s.reserva is distinct from n.reservas)
     returning s.id, s.usuario_id, s.status, s.reserva`,
  )
  const ligadas = new Set(itens.filter((i) => i.solicitacao).map((i) => i.reserva)).size
  const reservas = new Set(itens.map((i) => i.reserva)).size
  return { itens: itens.length, reservas, ligadas, mudaram }
}

/** Códigos do catálogo para o robô colar na ZMR37. */
export async function codigosCatalogo() {
  await garantirMateriais()
  const r = await query<{ codigo_sap: string }>(`select distinct codigo_sap from materiais where ativo and codigo_sap ~ '^[0-9]+$' order by 1`)
  return r.map((l) => l.codigo_sap)
}

/** Busca de materiais para montar o pedido (nome, código ou onde usa). */
export async function buscarMateriaisPedido(termo: string) {
  await garantirMateriais()
  const t = termo.trim()
  if (t.length < 2) return []
  return query<{ id: number; codigo_sap: string | null; nome: string | null; unidade: string | null; saldo_sap: string | null; area: string }>(
    `select m.id, m.codigo_sap, m.nome, m.unidade, m.saldo_sap, m.area from materiais m
      where m.ativo and m.nome is not null and (m.nome ilike $1 or m.codigo_sap ilike $1 or m.onde_usa ilike $1 or m.codigo_barras = $2)
      order by (m.codigo_sap is null), (m.status = 'confirmado') desc, m.nome limit 12`,
    [`%${t}%`, t],
  )
}
