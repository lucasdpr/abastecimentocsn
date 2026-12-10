import 'server-only'
import { query, queryOne } from '@/lib/db'
import { garantirMateriais, normalizarCodigo } from '@/lib/materiais'

/**
 * Consumo do quartinho (sabão, papel, copo…): os produtos são materiais da área 'quartinho' no mesmo catálogo.
 * O leitor de código de barras funciona como teclado (digita o número e aperta Enter). Bipou = baixa.
 * O saldo é o contado no app; cada movimento guarda quem fez e o saldo que ficou, e pode ser desfeito.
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
}
export type ResultadoBipe = {
  mov_id: number
  material_id: number
  nome: string | null
  unidade: string | null
  delta: number
  saldo: number
  minimo: number | null
}

export async function listarConsumo() {
  await garantirMateriais()
  return query<ProdutoConsumo>(
    `select m.id, m.codigo_barras, m.codigo_sap, m.nome, m.unidade, m.saldo, m.estoque_minimo,
            (select f.id from material_fotos f where f.material_id = m.id order by f.principal desc, f.id limit 1) as foto_id
       from materiais m where m.area = 'quartinho' and m.ativo
      order by (m.estoque_minimo is not null and m.saldo <= m.estoque_minimo) desc, m.nome nulls last, m.id`,
  )
}

export async function movimentosConsumo(limite = 60) {
  await garantirMateriais()
  return query<MovimentoConsumo>(
    `select v.id, v.material_id, m.nome, v.delta, v.saldo, v.tipo, v.por, v.em, v.desfeito
       from material_movimentos v join materiais m on m.id = v.material_id
      where m.area = 'quartinho' order by v.em desc, v.id desc limit $1`,
    [limite],
  )
}

/** Acha o produto pelo código bipado: primeiro o código de barras, depois o código SAP. */
async function acharProduto(codigo: string) {
  const sap = normalizarCodigo(codigo)
  return queryOne<{ id: number }>(
    `select id from materiais where ativo and area = 'quartinho' and (codigo_barras = $1 or codigo_sap = $2)
      order by (codigo_barras = $1) desc nulls last, id limit 1`,
    [codigo, sap],
  )
}

export class ProdutoNaoCadastrado extends Error {}

/** Baixa (delta negativo) ou reposição (positivo) de um produto bipado. Não deixa o saldo ficar negativo. */
export async function bipar(codigo: string, quantidade: number, repor: boolean, por: string): Promise<ResultadoBipe> {
  await garantirMateriais()
  const c = codigo.trim()
  if (!c) throw new Error('Código vazio.')
  if (!Number.isFinite(quantidade) || quantidade <= 0) throw new Error('Quantidade inválida.')
  const produto = await acharProduto(c)
  if (!produto) throw new ProdutoNaoCadastrado(`O código ${c} não está cadastrado.`)
  const delta = repor ? quantidade : -quantidade
  const r = await queryOne<ResultadoBipe>(
    `with m as (
       update materiais set saldo = saldo + $2, atualizado_em = now()
        where id = $1 and saldo + $2 >= 0
        returning id, nome, unidade, saldo, estoque_minimo
     ), v as (
       insert into material_movimentos (material_id, delta, saldo, tipo, por)
       select id, $2, saldo, $3, $4 from m returning id, material_id, delta
     )
     select v.id as mov_id, m.id as material_id, m.nome, m.unidade, v.delta::float8 as delta, m.saldo::float8 as saldo,
            m.estoque_minimo::float8 as minimo
       from v join m on m.id = v.material_id`,
    [produto.id, delta, repor ? 'reposicao' : 'baixa', por],
  )
  if (!r) {
    const atual = await queryOne<{
      nome: string | null
      saldo: string
      unidade: string | null
    }>('select nome, saldo, unidade from materiais where id = $1', [produto.id])
    throw new Error(
      `${atual?.nome ?? 'Produto'}: o app mostra só ${Number(atual?.saldo ?? 0).toLocaleString('pt-BR')} ${atual?.unidade ?? ''}. Peça para quem repõe corrigir a quantidade.`,
    )
  }
  return r
}

/** Desfaz um movimento (devolve o saldo). Quem fez pode desfazer; quem edita o estoque desfaz qualquer um. */
export async function desfazerMovimento(id: number, por: string, podeTodos: boolean) {
  await garantirMateriais()
  const r = await queryOne<{ id: number }>(
    `with v as (
       update material_movimentos set desfeito = true
        where id = $1 and not desfeito and tipo <> 'ajuste' and ($3 or por = $2)
          and exists (select 1 from materiais m where m.id = material_id and m.saldo - delta >= 0)
        returning material_id, delta
     )
     update materiais m set saldo = m.saldo - v.delta, atualizado_em = now() from v
      where m.id = v.material_id returning m.id`,
    [id, por, podeTodos],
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
}

/** Cadastra ou edita um produto do quartinho. Mudança de saldo vira um movimento de ajuste (fica no histórico). */
export async function salvarProduto(d: DadosProduto, por: string) {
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
      `with antes as (select saldo from materiais where id = $1 and area = 'quartinho')
       update materiais m set codigo_barras = $2, nome = $3, unidade = $4, saldo = $5, estoque_minimo = $6, codigo_sap = $7, atualizado_em = now()
         from antes where m.id = $1 returning ($5 - antes.saldo) as delta, m.saldo`,
      [d.id, codigo, nome, d.unidade.trim() || 'un', d.saldo, d.estoque_minimo, sap],
    )
    if (!r) throw new Error('Produto não encontrado.')
    if (Number(r.delta) !== 0) {
      await query(`insert into material_movimentos (material_id, delta, saldo, tipo, por) values ($1, $2, $3, 'ajuste', $4)`, [d.id, r.delta, r.saldo, por])
    }
    return d.id
  }
  const novo = await queryOne<{ id: number }>(
    `insert into materiais (codigo_barras, nome, unidade, saldo, estoque_minimo, codigo_sap, area, status)
     values ($1, $2, $3, $4, $5, $6, 'quartinho', 'confirmado') returning id`,
    [codigo, nome, d.unidade.trim() || 'un', d.saldo, d.estoque_minimo, sap],
  )
  if (novo && d.saldo > 0) {
    await query(`insert into material_movimentos (material_id, delta, saldo, tipo, por) values ($1, $2, $2, 'ajuste', $3)`, [novo.id, d.saldo, por])
  }
  return novo!.id
}

/** Tira o produto da lista (o histórico fica guardado). */
export async function removerProduto(id: number) {
  await garantirMateriais()
  await query(`update materiais set ativo = false, atualizado_em = now() where id = $1 and area = 'quartinho'`, [id])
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
export async function listaCompras() {
  await garantirMateriais()
  return query<ItemCompra>(
    `select id, nome, codigo_barras, codigo_sap, unidade, saldo, estoque_minimo, estoque_maximo,
            greatest(coalesce(estoque_maximo, estoque_minimo * 2) - saldo, 1) as comprar
       from materiais
      where area = 'quartinho' and ativo and estoque_minimo is not null and saldo <= estoque_minimo
      order by nome nulls last, id`,
  )
}

/** Liga o código de barras bipado a um produto que foi cadastrado sem código (evita duplicar na primeira bipada). */
export async function vincularCodigo(id: number, codigo: string) {
  await garantirMateriais()
  const c = codigo.trim()
  if (!c) throw new Error('Código vazio.')
  const outro = await queryOne<{ nome: string | null; id: number }>('select id, nome from materiais where codigo_barras = $1', [c])
  if (outro) throw new Error(`Este código já é de "${outro.nome ?? `material ${outro.id}`}".`)
  const r = await queryOne<{ nome: string | null }>(
    `update materiais set codigo_barras = $2, atualizado_em = now()
      where id = $1 and area = 'quartinho' and ativo and codigo_barras is null returning nome`,
    [id, c],
  )
  if (!r) throw new Error('Produto não encontrado ou já tem código.')
  return r.nome
}
