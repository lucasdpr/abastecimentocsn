import 'server-only'
import { randomUUID } from 'node:crypto'
import { pool, query, queryOne } from '@/lib/db'
import { AREAS_CONSUMO_SQL, type Estoque } from '@/lib/estoques'
import { garantirMateriais, normalizarCodigo } from '@/lib/materiais'

/**
 * Consumo (quartinho: limpeza e escritório; jato: material do jato): os produtos são materiais dessas áreas no mesmo catálogo.
 * O leitor de código de barras funciona como teclado (digita o número e aperta Enter). Os itens bipados vão para
 * uma lista; ao confirmar, a retirada (ou reposição) é gravada de uma vez com quem pegou/trouxe (matrícula, nome,
 * gerência). Cada movimento guarda também quem registrou e o saldo que ficou, e pode ser desfeito.
 */

export type ProdutoConsumo = {
  id: number
  codigo_barras: string | null
  codigo_sap: string | null
  nome: string | null
  unidade: string | null
  saldo: string
  estoque_minimo: string | null
  foto_id: number | null
}
export type MovimentoConsumo = {
  id: number
  material_id: number
  nome: string | null
  delta: string
  saldo: string
  tipo: 'baixa' | 'reposicao' | 'ajuste'
  por: string
  em: string
  desfeito: boolean
  matricula: string | null
  pessoa: string | null
  gerencia: string | null
  lote: string | null
}
export type ResultadoMovimento = {
  mov_id: number
  material_id: number
  nome: string | null
  unidade: string | null
  delta: number
  saldo: number
  minimo: number | null
  em: string
}
export type Pessoa = { matricula: string; nome: string; gerencia: string }

export async function listarConsumo(estoque: Estoque = 'quartinho') {
  await garantirMateriais()
  return query<ProdutoConsumo>(
    `select m.id, m.codigo_barras, m.codigo_sap, m.nome, m.unidade, m.saldo, m.estoque_minimo,
            (select f.id from material_fotos f where f.material_id = m.id order by f.principal desc, f.id limit 1) as foto_id
       from materiais m where m.area = $1 and m.ativo
      order by (m.estoque_minimo is not null and m.saldo <= m.estoque_minimo) desc, m.nome nulls last, m.id`,
    [estoque],
  )
}

export async function movimentosConsumo(estoque: Estoque = 'quartinho', limite = 60) {
  await garantirMateriais()
  return query<MovimentoConsumo>(
    `select v.id, v.material_id, m.nome, v.delta, v.saldo, v.tipo, v.por, v.em, v.desfeito, v.matricula, v.pessoa, v.gerencia, v.lote
       from material_movimentos v join materiais m on m.id = v.material_id
      where m.area = $1 order by v.em desc, v.id desc limit $2`,
    [estoque, limite],
  )
}

/** Matrícula como o app guarda: sem espaços e em maiúsculas (igual ao login). */
export const normalizarMatricula = (m: string) => m.replace(/\s+/g, '').toUpperCase()

export class SaldoInsuficiente extends Error {}

/**
 * Grava de uma vez os itens de uma retirada (baixa) ou reposição, com quem pegou/trouxe.
 * Tudo ou nada: se algum item ficaria negativo, nada é gravado e o erro lista quais.
 */
export async function registrarLote(
  itens: Array<{ id: number; quantidade: number }>,
  repor: boolean,
  pessoa: Pessoa,
  por: string,
  restrito: Estoque | null = null,
) {
  await garantirMateriais()
  const matricula = normalizarMatricula(pessoa.matricula)
  const nome = pessoa.nome.trim()
  const gerencia = pessoa.gerencia.trim().toUpperCase()
  if (!matricula || !nome || !gerencia) throw new Error(`Informe matrícula, nome e gerência de quem está ${repor ? 'trazendo' : 'retirando'}.`)
  const juntos = new Map<number, number>()
  for (const i of itens) {
    if (!Number.isInteger(i.id) || !Number.isFinite(i.quantidade) || i.quantidade <= 0) throw new Error('Quantidade inválida.')
    juntos.set(i.id, (juntos.get(i.id) ?? 0) + i.quantidade)
  }
  if (!juntos.size) throw new Error('Bipe pelo menos um item.')
  const lote = randomUUID()
  const cliente = await pool().connect()
  try {
    await cliente.query('begin')
    const feitos: ResultadoMovimento[] = []
    const faltou: string[] = []
    for (const [id, quantidade] of juntos) {
      const delta = repor ? quantidade : -quantidade
      const { rows } = await cliente.query<ResultadoMovimento>(
        `with m as (
           update materiais set saldo = saldo + $2, atualizado_em = now()
            where id = $1 and area in ${AREAS_CONSUMO_SQL} and ($9::text is null or area = $9) and ativo and saldo + $2 >= 0
            returning id, nome, unidade, saldo, estoque_minimo
         ), v as (
           insert into material_movimentos (material_id, delta, saldo, tipo, por, matricula, pessoa, gerencia, lote)
           select id, $2, saldo, $3, $4, $5, $6, $7, $8 from m returning id, material_id, delta, em
         )
         select v.id as mov_id, m.id as material_id, m.nome, m.unidade, v.delta::float8 as delta, m.saldo::float8 as saldo,
                m.estoque_minimo::float8 as minimo, v.em
           from v join m on m.id = v.material_id`,
        [id, delta, repor ? 'reposicao' : 'baixa', por, matricula, nome, gerencia, lote, restrito],
      )
      if (rows[0]) feitos.push(rows[0])
      else {
        const { rows: atual } = await cliente.query<{ nome: string | null; saldo: string; unidade: string | null }>(
          'select nome, saldo, unidade from materiais where id = $1',
          [id],
        )
        const a = atual[0]
        faltou.push(a ? `${a.nome ?? 'Produto'} (o app mostra ${Number(a.saldo).toLocaleString('pt-BR')} ${a.unidade ?? ''})` : `produto ${id} não encontrado`)
      }
    }
    if (faltou.length) {
      await cliente.query('rollback')
      throw new SaldoInsuficiente(
        `Nada foi gravado. Quantidade maior que o estoque do app em: ${faltou.join('; ')}. Corrija a quantidade ou peça para quem repõe acertar o estoque.`,
      )
    }
    await cliente.query('commit')
    return { lote, itens: feitos }
  } catch (erro) {
    if (!(erro instanceof SaldoInsuficiente)) await cliente.query('rollback').catch(() => {})
    throw erro
  } finally {
    cliente.release()
  }
}

/** Nome e gerência já usados com esta matrícula (último movimento) ou, sem movimento, o nome do usuário do app. */
export async function buscarPessoa(matricula: string): Promise<{ nome: string | null; gerencia: string | null } | null> {
  await garantirMateriais()
  const m = normalizarMatricula(matricula)
  if (!m) return null
  const mov = await queryOne<{ pessoa: string | null; gerencia: string | null }>(
    'select pessoa, gerencia from material_movimentos where matricula = $1 and pessoa is not null order by em desc limit 1',
    [m],
  )
  if (mov) return { nome: mov.pessoa, gerencia: mov.gerencia }
  const u = await queryOne<{ nome: string }>('select nome from usuarios where upper(matricula) = $1', [m])
  return u ? { nome: u.nome, gerencia: null } : null
}

/** Gerências que já apareceram nos movimentos (para sugerir no campo). */
export async function gerenciasUsadas() {
  await garantirMateriais()
  const r = await query<{ gerencia: string }>(
    'select gerencia from material_movimentos where gerencia is not null group by gerencia order by count(*) desc, gerencia limit 30',
  )
  return r.map((x) => x.gerencia)
}

export type FiltroHistorico = {
  estoque?: Estoque
  de?: string
  ate?: string
  busca?: string
  pessoa?: string
  gerencia?: string
  tipo?: string
  pagina?: number
}
export type LinhaHistorico = MovimentoConsumo & { codigo_sap: string | null; unidade: string | null }

/** Histórico de retiradas/reposições/correções do Consumo, com filtros. Datas no fuso de Brasília. */
export async function historicoConsumo(f: FiltroHistorico, limite = 100) {
  await garantirMateriais()
  const params: unknown[] = []
  const where: string[] = []
  const add = (sql: string, v: unknown) => {
    params.push(v)
    where.push(sql.replaceAll('$?', `$${params.length}`))
  }
  add('m.area = $?', f.estoque ?? 'quartinho')
  const dia = /^\d{4}-\d{2}-\d{2}$/
  if (f.de && dia.test(f.de)) add(`v.em >= ($?::date::timestamp at time zone 'America/Sao_Paulo')`, f.de)
  if (f.ate && dia.test(f.ate)) add(`v.em < (($?::date + 1)::timestamp at time zone 'America/Sao_Paulo')`, f.ate)
  if (f.busca?.trim()) add('(m.nome ilike $? or m.codigo_sap ilike $? or m.codigo_barras ilike $?)', `%${f.busca.trim()}%`)
  if (f.pessoa?.trim()) add('(v.matricula ilike $? or v.pessoa ilike $? or v.por ilike $?)', `%${f.pessoa.trim()}%`)
  if (f.gerencia?.trim()) add('v.gerencia ilike $?', f.gerencia.trim())
  if (f.tipo && ['baixa', 'reposicao', 'ajuste'].includes(f.tipo)) add('v.tipo = $?', f.tipo)
  const sqlWhere = `where ${where.join(' and ')}`
  const pagina = Math.max(1, f.pagina ?? 1)
  const [linhas, total] = await Promise.all([
    query<LinhaHistorico>(
      `select v.id, v.material_id, m.nome, m.codigo_sap, m.unidade, v.delta, v.saldo, v.tipo, v.por, v.em, v.desfeito,
              v.matricula, v.pessoa, v.gerencia, v.lote
         from material_movimentos v join materiais m on m.id = v.material_id ${sqlWhere}
        order by v.em desc, v.id desc ${limite ? `limit ${limite} offset ${(pagina - 1) * limite}` : ''}`,
      params,
    ),
    queryOne<{ n: number; tirado: string | null; reposto: string | null }>(
      `select count(*)::int as n,
              sum(-v.delta) filter (where v.tipo = 'baixa' and not v.desfeito) as tirado,
              sum(v.delta) filter (where v.tipo = 'reposicao' and not v.desfeito) as reposto
         from material_movimentos v join materiais m on m.id = v.material_id ${sqlWhere}`,
      params,
    ),
  ])
  return { linhas, total: total?.n ?? 0, porPagina: limite, tirado: Number(total?.tirado ?? 0), reposto: Number(total?.reposto ?? 0) }
}

/**
 * Desfaz um movimento (devolve o saldo). Quem fez pode desfazer retirada/reposição; quem edita o estoque desfaz
 * qualquer um, inclusive correção de quantidade.
 */
export async function desfazerMovimento(id: number, por: string, podeTodos: boolean, restrito: Estoque | null = null) {
  await garantirMateriais()
  const r = await queryOne<{ id: number }>(
    `with v as (
       update material_movimentos set desfeito = true
        where id = $1 and not desfeito and ($3 or (por = $2 and tipo <> 'ajuste'))
          and exists (select 1 from materiais m where m.id = material_id and m.saldo - delta >= 0 and ($4::text is null or m.area = $4))
        returning material_id, delta
     )
     update materiais m set saldo = m.saldo - v.delta, atualizado_em = now() from v
      where m.id = v.material_id returning m.id`,
    [id, por, podeTodos, restrito],
  )
  if (!r) throw new Error('Não deu para desfazer: já foi desfeito, é de outra pessoa ou o saldo ficaria negativo.')
}

export type DadosProduto = {
  id?: number
  codigo_barras: string
  nome: string
  unidade: string
  saldo: number
  estoque_minimo: number | null
  codigo_sap: string | null
  estoque?: Estoque
}

/** Cadastra ou edita um produto do Consumo (quartinho ou jato). Mudança de saldo vira um movimento de ajuste (fica no histórico). */
export async function salvarProduto(d: DadosProduto, por: string, restrito: Estoque | null = null) {
  await garantirMateriais()
  const codigo = d.codigo_barras.trim() || null
  const nome = d.nome.trim()
  if (!nome) throw new Error('Informe o nome do produto.')
  if (!Number.isFinite(d.saldo) || d.saldo < 0) throw new Error('Quantidade inválida.')
  if (d.estoque_minimo != null && (!Number.isFinite(d.estoque_minimo) || d.estoque_minimo < 0)) throw new Error('Mínimo inválido.')
  if (codigo) {
    const outro = await queryOne<{ id: number; nome: string | null }>('select id, nome from materiais where codigo_barras = $1 and id <> $2', [
      codigo,
      d.id ?? 0,
    ])
    if (outro) throw new Error(`Este código já é de "${outro.nome ?? `material ${outro.id}`}".`)
  }
  const sap = normalizarCodigo(d.codigo_sap)
  if (d.id) {
    const r = await queryOne<{ delta: string; saldo: string }>(
      `with antes as (select saldo from materiais where id = $1 and area in ${AREAS_CONSUMO_SQL} and ($8::text is null or area = $8))
       update materiais m set codigo_barras = $2, nome = $3, unidade = $4, saldo = $5, estoque_minimo = $6, codigo_sap = $7, atualizado_em = now()
         from antes where m.id = $1 returning ($5 - antes.saldo) as delta, m.saldo`,
      [d.id, codigo, nome, d.unidade.trim() || 'un', d.saldo, d.estoque_minimo, sap, restrito],
    )
    if (!r) throw new Error('Produto não encontrado.')
    if (Number(r.delta) !== 0) {
      await query(`insert into material_movimentos (material_id, delta, saldo, tipo, por) values ($1, $2, $3, 'ajuste', $4)`, [d.id, r.delta, r.saldo, por])
    }
    return d.id
  }
  const novo = await queryOne<{ id: number }>(
    `insert into materiais (codigo_barras, nome, unidade, saldo, estoque_minimo, codigo_sap, area, status)
     values ($1, $2, $3, $4, $5, $6, $7, 'confirmado') returning id`,
    [codigo, nome, d.unidade.trim() || 'un', d.saldo, d.estoque_minimo, sap, restrito ?? d.estoque ?? 'quartinho'],
  )
  if (novo && d.saldo > 0) {
    await query(`insert into material_movimentos (material_id, delta, saldo, tipo, por) values ($1, $2, $2, 'ajuste', $3)`, [novo.id, d.saldo, por])
  }
  return novo!.id
}

/** Tira o produto da lista (o histórico fica guardado). */
export async function removerProduto(id: number, restrito: Estoque | null = null) {
  await garantirMateriais()
  await query(`update materiais set ativo = false, atualizado_em = now() where id = $1 and area in ${AREAS_CONSUMO_SQL} and ($2::text is null or area = $2)`, [
    id,
    restrito,
  ])
}

export type ItemCompra = {
  id: number
  nome: string | null
  codigo_barras: string | null
  codigo_sap: string | null
  unidade: string | null
  saldo: string
  estoque_minimo: string
  estoque_maximo: string | null
  comprar: string
}

/** Produtos no mínimo ou abaixo. Sugestão: completar até o máximo (ou, sem máximo, até o dobro do mínimo). */
export async function listaCompras(estoque: Estoque = 'quartinho') {
  await garantirMateriais()
  return query<ItemCompra>(
    `select id, nome, codigo_barras, codigo_sap, unidade, saldo, estoque_minimo, estoque_maximo,
            greatest(coalesce(estoque_maximo, estoque_minimo * 2) - saldo, 1) as comprar
       from materiais
      where area = $1 and ativo and estoque_minimo is not null and saldo <= estoque_minimo
      order by nome nulls last, id`,
    [estoque],
  )
}

/** Liga o código de barras bipado a um produto que foi cadastrado sem código (evita duplicar na primeira bipada). */
export async function vincularCodigo(id: number, codigo: string, restrito: Estoque | null = null) {
  await garantirMateriais()
  const c = codigo.trim()
  if (!c) throw new Error('Código vazio.')
  const outro = await queryOne<{ nome: string | null; id: number }>('select id, nome from materiais where codigo_barras = $1', [c])
  if (outro) throw new Error(`Este código já é de "${outro.nome ?? `material ${outro.id}`}".`)
  const r = await queryOne<{ nome: string | null }>(
    `update materiais set codigo_barras = $2, atualizado_em = now()
      where id = $1 and area in ${AREAS_CONSUMO_SQL} and ($3::text is null or area = $3) and ativo and codigo_barras is null returning nome`,
    [id, c, restrito],
  )
  if (!r) throw new Error('Produto não encontrado ou já tem código.')
  return r.nome
}

/** Desfaz todos os itens de uma retirada/reposição de uma vez (tudo ou nada). Mesma regra de quem pode desfazer. */
export async function desfazerLote(lote: string, por: string, podeTodos: boolean, restrito: Estoque | null = null) {
  await garantirMateriais()
  const cliente = await pool().connect()
  try {
    await cliente.query('begin')
    const { rows } = await cliente.query<{ id: number }>(
      `select v.id from material_movimentos v join materiais m on m.id = v.material_id
        where v.lote = $1 and not v.desfeito and v.tipo <> 'ajuste' and ($3 or v.por = $2) and ($4::text is null or m.area = $4)
        for update of v`,
      [lote, por, podeTodos, restrito],
    )
    if (!rows.length) throw new Error('Nada para desfazer: já foi desfeito ou é de outra pessoa.')
    const { rowCount } = await cliente.query(
      `with v as (
         update material_movimentos set desfeito = true where id = any($1::int[]) returning material_id, delta
       ), s as (select material_id, sum(delta) as delta from v group by material_id)
       update materiais m set saldo = m.saldo - s.delta, atualizado_em = now() from s
        where m.id = s.material_id and m.saldo - s.delta >= 0`,
      [rows.map((r) => r.id)],
    )
    const { rows: afetados } = await cliente.query<{ n: number }>(
      'select count(distinct material_id)::int as n from material_movimentos where id = any($1::int[])',
      [rows.map((r) => r.id)],
    )
    if (rowCount !== afetados[0]?.n) throw new Error('Não deu para desfazer: o estoque de algum item ficaria negativo.')
    await cliente.query('commit')
  } catch (erro) {
    await cliente.query('rollback').catch(() => {})
    throw erro
  } finally {
    cliente.release()
  }
}
