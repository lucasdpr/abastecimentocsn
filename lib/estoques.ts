/**
 * Estoques que funcionam como Consumo (bipe, saldo no app, retirada no balcão, lista de compras).
 * Cada um é uma área do catálogo de materiais; o quartinho é limpeza e escritório, o jato é o material do jato.
 */
export const ESTOQUES = { quartinho: 'Quartinho', jato: 'Jato' } as const
export type Estoque = keyof typeof ESTOQUES
export const DESCRICAO_ESTOQUE: Record<Estoque, string> = { quartinho: 'Limpeza e escritório', jato: 'Material do jato' }

export const estoqueDe = (v?: string | null): Estoque => (v && v in ESTOQUES ? (v as Estoque) : 'quartinho')

/** Para SQL: áreas de consumo (ficam fora da auto declaração, do levantamento e da fila de identificação). */
export const AREAS_CONSUMO_SQL = "('quartinho', 'jato')"

/** Link de uma página do Consumo mantendo o estoque escolhido (o quartinho é o padrão e não aparece na URL). */
export const comEstoque = (caminho: string, estoque: Estoque) => (estoque === 'quartinho' ? caminho : `${caminho}?estoque=${estoque}`)
