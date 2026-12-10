// Code 128 (subconjunto B: letras, números e símbolos ASCII 32–126), o mesmo padrão das etiquetas do quartinho.
// Cada símbolo são 6 larguras alternando barra/espaço (a parada tem 7); soma 11 módulos (parada 13).
const PADROES = `
212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222
123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321
232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121
313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224
111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111
111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113
114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112
`
  .trim()
  .split(/\s+/)
const INICIO_B = 104
const PARADA = 106

/** Larguras (em módulos) de barras e espaços alternados, começando por barra. */
export function larguras128(texto: string): number[] {
  const valores = [...texto].map((c) => {
    const v = c.charCodeAt(0) - 32
    if (v < 0 || v > 94) throw new Error(`Caractere fora do Code 128: ${c}`)
    return v
  })
  const soma = valores.reduce((s, v, i) => s + v * (i + 1), INICIO_B)
  return [INICIO_B, ...valores, soma % 103, PARADA].flatMap((v) => [...PADROES[v]].map(Number))
}

/** SVG do código de barras (só as barras; o texto vai fora). Altura em módulos; zona de silêncio de 10 módulos de cada lado. */
export function svg128(texto: string, altura = 40): { largura: number; altura: number; caminho: string } {
  const ls = larguras128(texto)
  let x = 10
  const partes: string[] = []
  ls.forEach((w, i) => {
    if (i % 2 === 0) partes.push(`M${x} 0h${w}v${altura}h-${w}z`)
    x += w
  })
  return { largura: x + 10, altura, caminho: partes.join('') }
}
