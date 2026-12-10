import ExcelJS from 'exceljs'
import { NextResponse } from 'next/server'
import { pode, usuarioAtual } from '@/lib/auth'
import { listarLevantamento } from '@/lib/levantamento'
import { AREAS_MATERIAL, STATUS_MATERIAL } from '@/lib/materiais'

export const maxDuration = 60

const PREENCHER = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } } as const
const CABECALHO = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } } as const

/** Planilha para levantar no almoxarifado (ou no SAP) o código e a prateleira que faltam. Sobe de volta em Materiais › Levantamento. */
export async function GET(request: Request) {
  const usuario = await usuarioAtual()
  if (!usuario || !pode.verGestao(usuario)) return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 })
  const url = new URL(request.url)
  const todos = url.searchParams.get('todos') === '1'
  const materiais = await listarLevantamento(todos)

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Central de Abastecimento'
  const ws = wb.addWorksheet('Levantamento', { views: [{ state: 'frozen', ySplit: 2, xSplit: 2 }] })
  ws.columns = [
    { key: 'id', width: 7 },
    { key: 'nome', width: 42 },
    { key: 'onde_usa', width: 24 },
    { key: 'area', width: 16 },
    { key: 'unidade', width: 9 },
    { key: 'contado', width: 11 },
    { key: 'codigo', width: 14, style: { numFmt: '@' } },
    { key: 'prateleira', width: 12, style: { numFmt: '@' } },
    { key: 'status', width: 26 },
    { key: 'link', width: 14 },
  ]
  ws.mergeCells('A1:J1')
  ws.getCell('A1').value =
    'Preencha só as colunas amarelas (Contado, Código SAP, Prateleira). Não mude a coluna ID. Célula vazia não apaga nada. Depois suba em Materiais › Levantamento.'
  ws.getCell('A1').font = { bold: true, color: { argb: 'FF7F6000' } }
  ws.getCell('A1').alignment = { wrapText: true, vertical: 'middle' }
  ws.getRow(1).height = 32

  const cab = ws.getRow(2)
  cab.values = ['ID', 'Material', 'Onde usa', 'Área', 'Unidade', 'Contado', 'Código SAP', 'Prateleira', 'Situação', 'Abrir no app']
  cab.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = CABECALHO
  })

  for (const m of materiais) {
    const linha = ws.addRow({
      id: m.id,
      nome: m.nome ?? '(sem nome: ver foto no app)',
      onde_usa: m.onde_usa,
      area: AREAS_MATERIAL[m.area as keyof typeof AREAS_MATERIAL] ?? m.area,
      unidade: m.unidade,
      contado: m.quantidade_contada == null ? null : Number(m.quantidade_contada),
      codigo: m.codigo_sap,
      prateleira: m.localizacao,
      status: STATUS_MATERIAL[m.status as keyof typeof STATUS_MATERIAL] ?? m.status,
      link: { text: 'Ver foto', hyperlink: `${url.origin}/materiais/${m.id}` },
    })
    for (const k of ['contado', 'codigo', 'prateleira']) {
      const c = linha.getCell(k)
      c.fill = PREENCHER
      c.border = { top: { style: 'hair' }, bottom: { style: 'hair' }, left: { style: 'hair' }, right: { style: 'hair' } }
    }
    linha.getCell('link').font = { color: { argb: 'FF0563C1' }, underline: true }
  }
  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: 10 } }

  const buffer = await wb.xlsx.writeBuffer()
  const nome = `levantamento-materiais${todos ? '-todos' : ''}-${new Date().toISOString().slice(0, 10)}`
  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${nome}.xlsx"`,
      'cache-control': 'no-store',
    },
  })
}
