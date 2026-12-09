/**
 * Leitura das planilhas exportadas do SAP, reconhecendo as colunas pelo cabeçalho (o layout de cada pessoa muda a ordem).
 * Usado no navegador (importação na mão) e no servidor (robô). Sem dependências: recebe as linhas já como matriz.
 */

export const normal = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** "1.320,000" (Brasil), "1,320.000" (SAP em inglês), "10-" (negativo do SAP), "1320" ou número da célula. */
export function numero(v: unknown) {
  if (typeof v === 'number') return v
  const bruto = String(v ?? '').trim()
  const negativo = bruto.endsWith('-') || bruto.startsWith('-')
  let t = bruto.replace(/\s/g, '').replace(/^-|-$/g, '').replace(/[R$]/g, '')
  if (!t) return NaN
  const ultimaVirgula = t.lastIndexOf(',')
  const ultimoPonto = t.lastIndexOf('.')
  if (ultimaVirgula > ultimoPonto) t = t.replace(/\./g, '').replace(',', '.')
  else if (ultimoPonto > ultimaVirgula && ultimaVirgula >= 0) t = t.replace(/,/g, '')
  const n = Number(t)
  return negativo ? -n : n
}

/** Data do SAP: célula de data, "31.12.2026", "31/12/2026" ou "2026-12-31". Devolve AAAA-MM-DD. */
export function dataSap(v: unknown) {
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  const t = String(v ?? '').trim()
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

const marcado = (v: unknown) => {
  const t = normal(v)
  return t === 'x' || t === 'sim' || t === 's' || t === 'true' || t === '1'
}

type Teste = (t: string) => boolean
function localizador(cabecalho: unknown[]) {
  const h = cabecalho.map(normal)
  return (teste: Teste) => h.findIndex((t) => t !== '' && teste(t))
}
const ehCodigo: Teste = (t) =>
  t === 'material' || t.startsWith('cod') || t.includes('codigo') || t === 'n material' || t === 'no material' || t === 'n° material'

// ---------- Estoque (ZMR37, MB52 ou planilha código / nome / quantidade) ----------

export type LinhaEstoque = {
  codigo: string
  descricao: string | null
  unidade: string | null
  quantidade: number
  deposito: string | null
  preco: number | null
  valor: number | null
}

function mapearEstoque(cabecalho: unknown[]) {
  const achar = localizador(cabecalho)
  const codigo = achar(ehCodigo)
  const quantidade = achar(
    (t) =>
      !t.startsWith('valor') &&
      !t.startsWith('vlr') &&
      (t.includes('utiliza') || t.startsWith('quant') || t.startsWith('qtd') || t.includes('saldo') || t === 'estoque'),
  )
  if (codigo < 0 || quantidade < 0) return null
  return {
    codigo,
    quantidade,
    descricao: achar((t) => t.includes('descri') || t.includes('texto') || t === 'nome'),
    unidade: achar((t) => t.startsWith('unid') || t === 'um' || t === 'umb' || t === 'un'),
    deposito: achar((t) => t.includes('deposito') || t === 'dep' || t === 'dep.'),
    preco: achar((t) => t.includes('preco') || t.includes('pmp') || t === 'preço'),
    valor: achar((t) => (t.startsWith('valor') || t.startsWith('vlr')) && !t.includes('preco')),
  }
}

// ---------- Reservas (MB24) ----------

export type LinhaReserva = {
  reserva: string
  item: number
  codigo: string | null
  descricao: string | null
  quantidade: number | null
  quantidadeRetirada: number | null
  unidade: string | null
  dataNecessidade: string | null
  texto: string | null
  recebedor: string | null
  ordem: string | null
  centroCusto: string | null
  eliminado: boolean
  baixado: boolean
}

function mapearReservas(cabecalho: unknown[]) {
  const achar = localizador(cabecalho)
  const reserva = achar((t) => t === 'reserva' || t.startsWith('n reserva') || t.startsWith('no reserva') || t === 'n° reserva' || t === 'reserv.')
  if (reserva < 0) return null
  return {
    reserva,
    item: achar((t) => t === 'item' || t.startsWith('item ') || t === 'it.' || t === 'itm'),
    codigo: achar(ehCodigo),
    descricao: achar((t) => t.includes('texto breve') || t.includes('descri') || t === 'texto material'),
    quantidade: achar((t) => (t.includes('necess') && (t.startsWith('qt') || t.startsWith('quant'))) || t === 'quantidade' || t === 'qtd.'),
    quantidadeRetirada: achar((t) => (t.startsWith('qt') || t.startsWith('quant')) && t.includes('retir')),
    unidade: achar((t) => t.startsWith('unid') || t === 'um' || t === 'umr' || t === 'umb' || t.startsWith('um ')),
    dataNecessidade: achar((t) => t.includes('data') && t.includes('nec')),
    texto: achar((t) => (t.startsWith('texto') && !t.includes('breve') && !t.includes('material')) || t === 'txt.item' || t.includes('texto do item')),
    recebedor: achar((t) => t.startsWith('recebedor') || t.includes('receb')),
    ordem: achar((t) => t === 'ordem' || t.startsWith('n ordem') || t === 'n° ordem'),
    centroCusto: achar((t) => t.includes('centro custo') || t.includes('centro de custo') || t === 'ccusto'),
    eliminado: achar((t) => t.startsWith('elimin') || t === 'elim.' || t.includes('item eliminado')),
    baixado: achar((t) => t === 'rgf' || t.includes('retirada final') || t.includes('saida final') || t === 'baixa final'),
  }
}

/** Acha a linha de cabeçalho nas primeiras 10 linhas e converte o resto. */
function converter<M extends object, L>(linhas: unknown[][], mapear: (c: unknown[]) => M | null, linha: (b: unknown[], m: M) => L | null) {
  for (let i = 0; i < Math.min(10, linhas.length); i++) {
    const mapa = mapear(linhas[i])
    if (!mapa) continue
    const lidas: L[] = []
    let ignoradas = 0
    for (const bruta of linhas.slice(i + 1)) {
      const l = linha(bruta, mapa)
      if (l) lidas.push(l)
      else if (bruta.some((c) => String(c ?? '').trim())) ignoradas++
    }
    const rotulos = linhas[i].map((c) => String(c ?? '').trim())
    const colunas = Object.values(mapa)
      .filter((v): v is number => typeof v === 'number' && v >= 0)
      .map((c) => rotulos[c])
    return { linhas: lidas, colunas, ignoradas }
  }
  return null
}

const celula = (b: unknown[], i: number) => (i >= 0 ? String(b[i] ?? '').trim() || null : null)

export function lerEstoque(linhas: unknown[][]) {
  return converter(linhas, mapearEstoque, (b, m): LinhaEstoque | null => {
    const codigo = celula(b, m.codigo)
    const quantidade = numero(b[m.quantidade])
    if (!codigo || !Number.isFinite(quantidade)) return null
    const preco = m.preco >= 0 ? numero(b[m.preco]) : NaN
    const valor = m.valor >= 0 ? numero(b[m.valor]) : NaN
    return {
      codigo,
      quantidade,
      descricao: celula(b, m.descricao),
      unidade: celula(b, m.unidade),
      deposito: celula(b, m.deposito),
      preco: Number.isFinite(preco) ? preco : null,
      valor: Number.isFinite(valor) ? valor : null,
    }
  })
}

export function lerReservas(linhas: unknown[][]) {
  return converter(linhas, mapearReservas, (b, m): LinhaReserva | null => {
    const reserva = celula(b, m.reserva)?.replace(/^0+(?=\d)/, '')
    if (!reserva || !/^\d+$/.test(reserva)) return null
    const item = m.item >= 0 ? numero(b[m.item]) : 0
    const quantidade = m.quantidade >= 0 ? numero(b[m.quantidade]) : NaN
    const retirada = m.quantidadeRetirada >= 0 ? numero(b[m.quantidadeRetirada]) : NaN
    return {
      reserva,
      item: Number.isFinite(item) ? item : 0,
      codigo: celula(b, m.codigo),
      descricao: celula(b, m.descricao),
      quantidade: Number.isFinite(quantidade) ? quantidade : null,
      quantidadeRetirada: Number.isFinite(retirada) ? retirada : null,
      unidade: celula(b, m.unidade),
      dataNecessidade: m.dataNecessidade >= 0 ? dataSap(b[m.dataNecessidade]) : null,
      texto: celula(b, m.texto),
      recebedor: celula(b, m.recebedor),
      ordem: celula(b, m.ordem)?.replace(/^0+(?=\d)/, '') ?? null,
      centroCusto: celula(b, m.centroCusto),
      eliminado: m.eliminado >= 0 && marcado(b[m.eliminado]),
      baixado: m.baixado >= 0 && marcado(b[m.baixado]),
    }
  })
}

/** Texto CSV/TXT exportado do SAP em matriz (descobre o separador pelas primeiras linhas). */
export function linhasDeTexto(texto: string) {
  const linhas = texto.split(/\r?\n/)
  const amostra = linhas.slice(0, 10).join('\n')
  const separador = ['\t', ';', '|', ','].sort((a, b) => amostra.split(b).length - amostra.split(a).length)[0]
  return linhas.map((l) => l.split(separador))
}

/** Número da solicitação do app escrito no texto da reserva: "SOL-0012", "SOL 12", "sol12". */
export function numeroSolicitacao(texto: string | null | undefined) {
  const m = String(texto ?? '').match(/\bSOL\s*[-–.:]?\s*0*(\d{1,7})\b/i)
  return m ? Number(m[1]) : null
}

type PlanilhaExcel = { eachRow: (opcoes: { includeEmpty: boolean }, fn: (row: { values: unknown }) => void) => void }

/** Planilha do ExcelJS em matriz de valores simples (fórmula vira resultado; rich text vira texto). */
export function matrizDaPlanilha(ws: PlanilhaExcel) {
  const linhas: unknown[][] = []
  ws.eachRow({ includeEmpty: true }, (row) => {
    const valores = Array.isArray(row.values) ? (row.values as unknown[]).slice(1) : []
    linhas.push(
      valores.map((v) => {
        if (v && typeof v === 'object' && !(v instanceof Date)) {
          const o = v as Record<string, unknown>
          if ('result' in o) return o.result
          if ('richText' in o && Array.isArray(o.richText)) return (o.richText as Array<{ text: string }>).map((r) => r.text).join('')
          if ('text' in o) return o.text
        }
        return v
      }),
    )
  })
  return linhas
}
