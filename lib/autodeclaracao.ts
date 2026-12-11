import 'server-only'
import { query } from '@/lib/db'
import { garantirMateriais } from '@/lib/materiais'

/**
 * Auto declaração no modelo "Base GGMA": para cada material contado que está com a gerência (oficina e inventário,
 * fora o quartinho), dizer se é consumo ou sobressalente, se vai aplicar (data e ordem) ou devolver (motivo), e o valor.
 * GG é sempre GGMA. O valor unitário vem do preço médio do SAP (ZMR37) quando já foi importado.
 */

export const GG = 'GGMA'
export const TIPOS_MATERIAL = { consumo: 'Consumo', sobressalente: 'Sobressalente' } as const
export const DEFINICOES = { aplicar: 'Aplicar', devolver: 'Devolver' } as const

export type LinhaAutodeclaracao = {
  id: number
  codigo_sap: string | null
  nome: string | null
  quantidade: string | null
  unidade: string | null
  area: string
  gerencia: string | null
  tipo_material: keyof typeof TIPOS_MATERIAL | null
  definicao: keyof typeof DEFINICOES | null
  data_aplicacao: string | null
  ordem_manutencao: string | null
  tipo_evento: string | null
  motivo_devolucao: string | null
  valor_unitario: string | null
}

const FILTRO = `m.ativo and m.area not in ('quartinho', 'jato') and m.quantidade_contada is not null`

export async function listarAutodeclaracao({ pendentes }: { pendentes?: boolean } = {}) {
  await garantirMateriais()
  return query<LinhaAutodeclaracao>(
    `select m.id, m.codigo_sap, m.nome, m.quantidade_contada as quantidade, m.unidade, m.area, m.gerencia, m.tipo_material, m.definicao,
            m.data_aplicacao, m.ordem_manutencao, m.tipo_evento, m.motivo_devolucao, s.preco_medio as valor_unitario
       from materiais m left join sap_estoque s on s.codigo = m.codigo_sap
      where ${FILTRO} ${pendentes ? `and (m.tipo_material is null or m.definicao is null or (m.definicao = 'devolver' and m.motivo_devolucao is null))` : ''}
      order by (m.definicao is not null and m.tipo_material is not null), m.nome nulls last, m.id`,
  )
}

const CAMPOS = ['gerencia', 'tipo_material', 'definicao', 'data_aplicacao', 'ordem_manutencao', 'tipo_evento', 'motivo_devolucao'] as const
export type CampoAutodeclaracao = (typeof CAMPOS)[number]

function validar(campo: CampoAutodeclaracao, valor: string | null) {
  if (!CAMPOS.includes(campo)) throw new Error('Campo inválido.')
  const v = valor?.trim() || null
  if (v == null) return null
  if (campo === 'tipo_material' && !(v in TIPOS_MATERIAL)) throw new Error('Tipo de material inválido.')
  if (campo === 'definicao' && !(v in DEFINICOES)) throw new Error('Definição inválida.')
  if (campo === 'data_aplicacao' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Data inválida.')
  return v.slice(0, 200)
}

export async function salvarCampo(id: number, campo: CampoAutodeclaracao, valor: string | null) {
  await garantirMateriais()
  const v = validar(campo, valor)
  // O nome da coluna vem da lista fechada CAMPOS (validado acima), nunca do usuário.
  await query(`update materiais set ${campo} = $2, atualizado_em = now() where id = $1`, [id, v])
}

/** Preenche um campo em todos os materiais da auto declaração que ainda estão sem ele (ex.: G e Tipo de evento). */
export async function preencherVazios(campo: CampoAutodeclaracao, valor: string) {
  await garantirMateriais()
  const v = validar(campo, valor)
  if (v == null) throw new Error('Informe o valor.')
  const r = await query<{ id: number }>(`update materiais m set ${campo} = $1, atualizado_em = now() where ${FILTRO} and m.${campo} is null returning m.id`, [
    v,
  ])
  return r.length
}
