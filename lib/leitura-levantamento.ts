import { normal } from '@/lib/leitura-sap'

/** Uma linha da planilha de levantamento preenchida (só o que importa para gravar). */
export type LinhaLevantamento = { id: number; codigo: string | null; prateleira: string | null; quantidade: number | null }

const textoCelula = (v: unknown) => {
  if (v == null) return null
  if (typeof v === 'number') return String(v)
  const s = String(v).trim()
  return s || null
}

function quantidadeCelula(v: unknown) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null
  const s = String(v).trim().replace(/\./g, '').replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * Lê a planilha baixada em Materiais › Levantamento depois de preenchida.
 * Acha o cabeçalho (ID + Código SAP/Prateleira/Contado) nas primeiras linhas; o resto das colunas é ignorado.
 */
export function lerLevantamento(matriz: unknown[][]): { linhas: LinhaLevantamento[]; colunas: string[] } | null {
  for (let h = 0; h < Math.min(matriz.length, 10); h++) {
    const cab = (matriz[h] ?? []).map(normal)
    const id = cab.findIndex((c) => c === 'id')
    if (id < 0) continue
    const codigo = cab.findIndex((c) => c === 'codigo sap' || c === 'codigo')
    const prateleira = cab.findIndex((c) => c.startsWith('prateleira') || c.startsWith('localizacao'))
    const quantidade = cab.findIndex((c) => c === 'contado' || c.startsWith('qtd') || c === 'quantidade' || c === 'quantidade contada')
    if (codigo < 0 && prateleira < 0 && quantidade < 0) continue
    const colunas = [codigo >= 0 && 'Código SAP', prateleira >= 0 && 'Prateleira', quantidade >= 0 && 'Contado'].filter(Boolean) as string[]
    const linhas: LinhaLevantamento[] = []
    for (const linha of matriz.slice(h + 1)) {
      const n = Number(linha?.[id])
      if (!Number.isInteger(n) || n <= 0) continue
      const pr = prateleira >= 0 ? textoCelula(linha[prateleira]) : null
      linhas.push({
        id: n,
        codigo: codigo >= 0 ? textoCelula(linha[codigo]) : null,
        prateleira: pr ? pr.toUpperCase().replace(/\s+/g, ' ') : null,
        quantidade: quantidade >= 0 ? quantidadeCelula(linha[quantidade]) : null,
      })
    }
    return { linhas, colunas }
  }
  return null
}
