import 'server-only'
import { query, queryOne } from '@/lib/db'
import { AREAS_MATERIAL, garantirMateriais, normalizarCodigo } from '@/lib/materiais'

/**
 * Identificação de materiais no app: qualquer pessoa logada responde ("o que é isto?") e cadastra material novo
 * com foto; quem edita o estoque (admin e abastecimento) escolhe a resposta certa, corrige e confirma.
 * "Não sei" fica registrado, mas não conta como resposta: o material continua na fila de identificação.
 */

/** pendente = ninguém deu resposta útil; respondido = tem resposta, falta confirmar; confirmado não muda sozinho. */
export async function recalcularStatus(materialId: number) {
  await query(
    `update materiais m set status = case when exists (select 1 from material_identificacoes i where i.material_id = m.id and not i.nao_sei)
                                          then 'respondido' else 'pendente' end,
            atualizado_em = now()
      where m.id = $1 and m.status <> 'confirmado'`,
    [materialId],
  )
}

export type DadosResposta = {
  nome: string | null
  codigo_sap: string | null
  onde_usa: string | null
  quantidade: number | null
  unidade: string | null
  observacao: string | null
  nao_sei: boolean
}

const texto = (v: string | null | undefined) => (v ?? '').trim() || null

export async function responderMaterial(materialId: number, d: DadosResposta, por: string) {
  await garantirMateriais()
  const r = {
    ...d,
    nome: texto(d.nome),
    onde_usa: texto(d.onde_usa),
    unidade: texto(d.unidade),
    observacao: texto(d.observacao),
    codigo_sap: normalizarCodigo(d.codigo_sap),
  }
  if (!r.nao_sei && !r.nome && !r.codigo_sap) throw new Error('Diga pelo menos o nome ou o código SAP (ou marque "não sei").')
  if (r.quantidade != null && (!Number.isFinite(r.quantidade) || r.quantidade < 0)) throw new Error('Quantidade inválida.')
  const existe = await queryOne<{ id: number }>('select id from materiais where id = $1', [materialId])
  if (!existe) throw new Error('Material não encontrado.')
  await query(
    `insert into material_identificacoes (material_id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, nao_sei, por)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [materialId, r.nome, r.codigo_sap, r.onde_usa, r.quantidade, r.unidade, r.observacao, r.nao_sei, por],
  )
  await recalcularStatus(materialId)
}

/** A resposta escolhida passa a valer para o catálogo e o material fica identificado. */
export async function escolherResposta(materialId: number, respostaId: number) {
  await garantirMateriais()
  const r = await queryOne<{
    nome: string | null
    codigo_sap: string | null
    onde_usa: string | null
    unidade: string | null
    quantidade: string | null
    nao_sei: boolean
  }>('select nome, codigo_sap, onde_usa, unidade, quantidade, nao_sei from material_identificacoes where id = $1 and material_id = $2', [
    respostaId,
    materialId,
  ])
  if (!r) throw new Error('Resposta não encontrada.')
  if (r.nao_sei || (!r.nome && !r.codigo_sap)) throw new Error('Essa resposta não identifica o material.')
  await query('update material_identificacoes set escolhida = (id = $2) where material_id = $1', [materialId, respostaId])
  await query(
    `update materiais set nome = coalesce($2, nome), codigo_sap = coalesce($3, codigo_sap), onde_usa = coalesce($4, onde_usa),
            unidade = coalesce($5, unidade), quantidade_contada = coalesce($6, quantidade_contada),
            status = 'confirmado', nao_sei = false, atualizado_em = now()
      where id = $1`,
    [materialId, r.nome, normalizarCodigo(r.codigo_sap), r.onde_usa, r.unidade, r.quantidade],
  )
}

export type DadosMaterial = {
  nome: string | null
  codigo_sap: string | null
  onde_usa: string | null
  unidade: string | null
  area: string
  quantidade_contada: number | null
  estoque_minimo: number | null
  estoque_maximo: number | null
  observacao: string | null
  localizacao?: string | null
}

function validar(d: DadosMaterial) {
  if (!(d.area in AREAS_MATERIAL)) throw new Error('Área inválida.')
  for (const [rotulo, v] of [
    ['Quantidade', d.quantidade_contada],
    ['Mínimo', d.estoque_minimo],
    ['Máximo', d.estoque_maximo],
  ] as const) {
    if (v != null && (!Number.isFinite(v) || v < 0)) throw new Error(`${rotulo} inválido.`)
  }
  if (d.estoque_minimo != null && d.estoque_maximo != null && d.estoque_minimo > d.estoque_maximo) throw new Error('O mínimo não pode ser maior que o máximo.')
}

/** Outro material com o mesmo código SAP (o código é a chave de reconhecimento). */
export async function materialComCodigo(codigo: string | null, exceto = 0) {
  const c = normalizarCodigo(codigo)
  if (!c) return null
  return queryOne<{ id: number; nome: string | null }>('select id, nome from materiais where codigo_sap = $1 and id <> $2 order by id limit 1', [c, exceto])
}

/** Edição de quem controla o estoque. confirmar = o material passa a valer como identificado. */
export async function salvarMaterial(id: number, d: DadosMaterial, confirmar: boolean) {
  await garantirMateriais()
  validar(d)
  const nome = texto(d.nome)
  const codigo = normalizarCodigo(d.codigo_sap)
  if (confirmar && !nome) throw new Error('Para confirmar, informe o nome.')
  const r = await queryOne<{ id: number }>(
    `update materiais set nome = $2, codigo_sap = $3, onde_usa = $4, unidade = $5, area = $6, quantidade_contada = $7,
            estoque_minimo = $8, estoque_maximo = $9, observacao = $10, localizacao = $12,
            status = case when $11 then 'confirmado' else status end, nao_sei = case when $11 then false else nao_sei end,
            atualizado_em = now()
      where id = $1 returning id`,
    [
      id,
      nome,
      codigo,
      texto(d.onde_usa),
      texto(d.unidade),
      d.area,
      d.quantidade_contada,
      d.estoque_minimo,
      d.estoque_maximo,
      texto(d.observacao),
      confirmar,
      texto(d.localizacao),
    ],
  )
  if (!r) throw new Error('Material não encontrado.')
}

export type Foto = { tipo: string; dados: Buffer }

/** Material novo (chegou e ninguém conhece, ou ainda não está no catálogo). Quem edita já pode cadastrar identificado. */
export async function novoMaterial(d: DadosMaterial, foto: Foto | null, confirmar: boolean, por: string) {
  await garantirMateriais()
  validar(d)
  const nome = texto(d.nome)
  const codigo = normalizarCodigo(d.codigo_sap)
  if (!foto && !nome && !codigo) throw new Error('Mande pelo menos a foto, o nome ou o código.')
  const novo = await queryOne<{ id: number }>(
    `insert into materiais (nome, codigo_sap, onde_usa, unidade, area, quantidade_contada, estoque_minimo, estoque_maximo, observacao, status, localizacao)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
    [
      nome,
      codigo,
      texto(d.onde_usa),
      texto(d.unidade),
      d.area,
      d.quantidade_contada,
      d.estoque_minimo,
      d.estoque_maximo,
      texto(d.observacao),
      confirmar && nome ? 'confirmado' : 'pendente',
      texto(d.localizacao),
    ],
  )
  const id = novo!.id
  if (foto) await adicionarFoto(id, foto)
  // O que a pessoa sabia vira a primeira resposta (fica registrado quem disse).
  if (!(confirmar && nome) && (nome || codigo)) {
    await query(
      `insert into material_identificacoes (material_id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, por)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, nome, codigo, texto(d.onde_usa), d.quantidade_contada, texto(d.unidade), texto(d.observacao), por],
    )
    await recalcularStatus(id)
  }
  return id
}

export async function adicionarFoto(materialId: number, foto: Foto) {
  await garantirMateriais()
  if (!foto.tipo.startsWith('image/')) throw new Error('O arquivo não é uma imagem.')
  if (foto.dados.length > 3 * 1024 * 1024) throw new Error('Foto grande demais (máximo 3 MB).')
  const temPrincipal = await queryOne<{ n: number }>('select count(*)::int as n from material_fotos where material_id = $1 and principal', [materialId])
  await query('insert into material_fotos (material_id, tipo, dados, principal) values ($1, $2, $3, $4)', [materialId, foto.tipo, foto.dados, !temPrincipal?.n])
}

export type ItemFila = {
  id: number
  nome: string | null
  codigo_sap: string | null
  onde_usa: string | null
  observacao: string | null
  lote: string | null
  numero_no_lote: number | null
  fotos: number[]
}

/**
 * Próximo material da fila de identificação para esta pessoa: ainda sem resposta útil e que ela não respondeu.
 * Anda em ordem de id a partir de "depois" e dá a volta no fim da fila.
 */
export async function proximoDaFila(por: string, depois = 0) {
  await garantirMateriais()
  const filtro = `from materiais m where m.status = 'pendente' and m.area not in ('quartinho', 'jato')
      and not exists (select 1 from material_identificacoes i where i.material_id = m.id and i.por = $1)`
  const [{ faltam }] = await query<{ faltam: number }>(`select count(*)::int as faltam ${filtro}`, [por])
  const proximo =
    (await queryOne<{ id: number }>(`select m.id ${filtro} and m.id > $2 order by m.id limit 1`, [por, depois])) ??
    (await queryOne<{ id: number }>(`select m.id ${filtro} order by m.id limit 1`, [por]))
  if (!proximo) return { item: null, faltam }
  const item = await queryOne<ItemFila>(
    `select m.id, m.nome, m.codigo_sap, m.onde_usa, m.observacao, m.lote, m.numero_no_lote,
            coalesce((select array_agg(f.id order by f.principal desc, f.id) from material_fotos f where f.material_id = m.id), '{}') as fotos
       from materiais m where m.id = $1`,
    [proximo.id],
  )
  return { item, faltam }
}
