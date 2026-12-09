import 'server-only'
import { timingSafeEqual } from 'node:crypto'

/** Chave do robô (variável ROBO_TOKEN na Vercel). Sem ela, o envio automático fica desligado. */
export function tokenRobo() {
  const token = process.env.ROBO_TOKEN ?? ''
  return token.length >= 24 ? token : null
}

export function roboAutorizado(request: Request) {
  const esperado = tokenRobo()
  if (!esperado) return false
  const recebido = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(recebido)
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** O robô mostra a resposta numa caixa do Windows (VBScript): sem acentos para não embaralhar. */
export function semAcento(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '')
}

export const PREFIXO_ROBO = '[Robô]'

/** Planilha enviada pelo robô (xlsx, ou csv/txt exportado do SAP) em matrizes de valores, uma por aba. */
export async function abasDoArquivo(arquivo: File): Promise<unknown[][][]> {
  const { linhasDeTexto, matrizDaPlanilha } = await import('@/lib/leitura-sap')
  if (/\.(csv|txt)$/i.test(arquivo.name)) {
    // O SAP costuma exportar TXT em Windows-1252: se vier caractere inválido em UTF-8, relê como latin1.
    const bytes = Buffer.from(await arquivo.arrayBuffer())
    let texto = bytes.toString('utf8')
    if (texto.includes('�')) texto = bytes.toString('latin1')
    return [linhasDeTexto(texto)]
  }
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(await arquivo.arrayBuffer()) as unknown as ArrayBuffer)
  return wb.worksheets.map((ws) => matrizDaPlanilha(ws))
}

/** Resposta em texto simples para a caixa de mensagem do robô. */
export function respostaRobo(status: number, linhas: string[]) {
  return new Response(semAcento(linhas.join('\r\n')) + '\r\n', { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
