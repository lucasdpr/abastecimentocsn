import ExcelJS from 'exceljs'
import { NextResponse } from 'next/server'
import { pode, usuarioAtual } from '@/lib/auth'
import { DEFINICOES, GG, listarAutodeclaracao, TIPOS_MATERIAL } from '@/lib/autodeclaracao'

export const maxDuration = 60

// Mesmo cabeçalho, larguras e listas do modelo "Auto declaração Revisão" (aba Base GGMA; listas na aba oculta Planilha2).
const COLUNAS = [
  ['GG', 7.71],
  ['G', 7.71],
  ['Tipo de material', 21.29],
  ['Cód. ', 13.14],
  ['Descrição ', 44.86],
  ['Qtd.', 10.43],
  ['Definição', 22],
  ['Data de aplicação ', 23.71],
  ['Ordem de manutenção', 26.29],
  ['Tipo de Evento', 26.29],
  ['Motivo Devolução', 26.29],
  ['Valor Unitario', 20.14],
  ['Valor Total', 20.14],
] as const
const CONTABIL = '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-'

/** Planilha da auto declaração no modelo Base GGMA, com todos os materiais contados (oficina e inventário). */
export async function GET() {
  const usuario = await usuarioAtual()
  if (!usuario || !pode.verGestao(usuario)) return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 })
  const linhas = await listarAutodeclaracao()

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Central de Abastecimento'
  const ws = wb.addWorksheet('Base GGMA', { views: [{ showGridLines: false, state: 'frozen', ySplit: 2 }] })
  const listas = wb.addWorksheet('Planilha2', { state: 'hidden' })
  listas.getCell('A1').value = DEFINICOES.aplicar
  listas.getCell('A2').value = DEFINICOES.devolver
  listas.getCell('A4').value = TIPOS_MATERIAL.consumo
  listas.getCell('A5').value = TIPOS_MATERIAL.sobressalente

  ws.columns = COLUNAS.map(([, width]) => ({ width }))
  const cabecalho = ws.getRow(2)
  COLUNAS.forEach(([titulo], i) => {
    const c = cabecalho.getCell(i + 1)
    c.value = titulo
    c.font = { bold: true, size: 11, color: { theme: 0 }, name: 'Calibri', family: 2 }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { theme: 4, tint: -0.2499771111178 } as Partial<ExcelJS.Color> }
    c.alignment = { horizontal: 'center', vertical: 'middle' }
    c.border = { left: { style: 'thin' }, right: { style: 'thin' }, top: { style: 'thin' }, bottom: { style: 'thin' } }
  })

  const borda = { left: { style: 'thin' as const }, right: { style: 'thin' as const }, top: { style: 'thin' as const }, bottom: { style: 'thin' as const } }
  linhas.forEach((m, i) => {
    const r = i + 3
    const codigo = m.codigo_sap && /^\d+$/.test(m.codigo_sap) ? Number(m.codigo_sap) : m.codigo_sap
    const qtd = m.quantidade == null ? null : Number(m.quantidade)
    const unitario = m.valor_unitario == null ? null : Number(m.valor_unitario)
    const row = ws.getRow(r)
    row.values = [
      GG,
      m.gerencia,
      m.tipo_material ? TIPOS_MATERIAL[m.tipo_material] : null,
      codigo,
      m.nome,
      qtd,
      m.definicao ? DEFINICOES[m.definicao] : null,
      m.data_aplicacao ? new Date(`${m.data_aplicacao}T12:00:00Z`) : null,
      m.ordem_manutencao,
      m.tipo_evento,
      m.motivo_devolucao,
      unitario,
      unitario != null && qtd != null ? { formula: `IF(L${r}="","",F${r}*L${r})`, result: unitario * qtd } : null,
    ]
    for (let c = 1; c <= COLUNAS.length; c++) row.getCell(c).border = borda
    row.getCell(8).numFmt = 'dd/mm/yyyy'
    row.getCell(12).numFmt = CONTABIL
    row.getCell(13).numFmt = CONTABIL
  })
  const ultima = Math.max(3, linhas.length + 2)
  // Listas de escolha iguais às do modelo: Definição (Aplicar/Devolver) e Tipo de material (Consumo/Sobressalente).
  for (let r = 3; r <= ultima; r++) {
    ws.getCell(`G${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['Planilha2!$A$1:$A$2'], showErrorMessage: true }
    ws.getCell(`C${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['Planilha2!$A$4:$A$5'], showErrorMessage: true }
  }
  ws.autoFilter = `A2:M${ultima}`

  const buffer = await wb.xlsx.writeBuffer()
  const mes = new Date().toLocaleString('pt-BR', { month: 'long', timeZone: 'America/Sao_Paulo' })
  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="Auto_declaracao_GGMA_${mes}.xlsx"`,
      'cache-control': 'no-store',
    },
  })
}
