'use client'

import { useState, useTransition } from 'react'
import { FileUp } from 'lucide-react'
import { importarSap, type ResultadoSap } from '@/app/(app)/materiais/acoes'

type Linha = { codigo: string; descricao: string | null; unidade: string | null; quantidade: number; deposito: string | null }
type Lido = { arquivo: string; linhas: Linha[]; colunas: string[]; ignoradas: number }

const normal = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

/** Reconhece as colunas pelo cabeçalho: serve para MB52, ZMR37 ou planilha montada (código / nome / quantidade). */
function mapear(cabecalho: unknown[]) {
  const h = cabecalho.map(normal)
  const achar = (teste: (t: string) => boolean) => h.findIndex((t) => t && teste(t))
  const codigo = achar((t) => t === 'material' || t.startsWith('cod') || t.includes('codigo') || t === 'n material' || t === 'no material')
  const quantidade = achar((t) => t.includes('utiliza') || t.startsWith('quant') || t.startsWith('qtd') || t.includes('saldo') || t === 'estoque')
  if (codigo < 0 || quantidade < 0) return null
  return {
    codigo,
    quantidade,
    descricao: achar((t) => t.includes('descri') || t.includes('texto') || t === 'nome'),
    unidade: achar((t) => t.startsWith('unid') || t === 'um' || t === 'umb' || t === 'un'),
    deposito: achar((t) => t.includes('deposito') || t === 'dep' || t === 'dep.'),
    rotulos: cabecalho.map((c) => String(c ?? '')),
  }
}

/** "1.320,000" (Brasil), "1,320.000" (SAP em inglês), "1320" ou número da célula. */
function numero(v: unknown) {
  if (typeof v === 'number') return v
  let t = String(v ?? '')
    .replace(/\s/g, '')
    .replace(/-$/, '')
  const negativo = /-$/.test(String(v ?? '').trim()) || t.startsWith('-')
  t = t.replace(/^-/, '')
  if (!t) return NaN
  const ultimaVirgula = t.lastIndexOf(',')
  const ultimoPonto = t.lastIndexOf('.')
  if (ultimaVirgula > ultimoPonto) t = t.replace(/\./g, '').replace(',', '.')
  else if (ultimoPonto > ultimaVirgula && ultimaVirgula >= 0) t = t.replace(/,/g, '')
  const n = Number(t)
  return negativo ? -n : n
}

function converter(linhasBrutas: unknown[][], arquivo: string): Lido | null {
  for (let i = 0; i < Math.min(10, linhasBrutas.length); i++) {
    const mapa = mapear(linhasBrutas[i])
    if (!mapa) continue
    const linhas: Linha[] = []
    let ignoradas = 0
    for (const bruta of linhasBrutas.slice(i + 1)) {
      const codigo = String(bruta[mapa.codigo] ?? '').trim()
      const quantidade = numero(bruta[mapa.quantidade])
      if (!codigo || !Number.isFinite(quantidade)) {
        if (bruta.some((c) => String(c ?? '').trim())) ignoradas++
        continue
      }
      const texto = (indice: number) => (indice >= 0 ? String(bruta[indice] ?? '').trim() || null : null)
      linhas.push({ codigo, quantidade, descricao: texto(mapa.descricao), unidade: texto(mapa.unidade), deposito: texto(mapa.deposito) })
    }
    const colunas = [mapa.codigo, mapa.descricao, mapa.quantidade, mapa.unidade, mapa.deposito].filter((c) => c >= 0).map((c) => mapa.rotulos[c])
    return { arquivo, linhas, colunas, ignoradas }
  }
  return null
}

async function lerArquivo(arquivo: File): Promise<Lido | null> {
  if (/\.(csv|txt)$/i.test(arquivo.name)) {
    const texto = await arquivo.text()
    const linhas = texto.split(/\r?\n/)
    const amostra = linhas.slice(0, 10).join('\n')
    const separador = ['\t', ';', '|', ','].sort((a, b) => amostra.split(b).length - amostra.split(a).length)[0]
    return converter(
      linhas.map((l) => l.split(separador)),
      arquivo.name,
    )
  }
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await arquivo.arrayBuffer())
  for (const ws of wb.worksheets) {
    const linhas: unknown[][] = []
    ws.eachRow({ includeEmpty: true }, (row) => {
      const valores = (row.values as unknown[]).slice(1).map((v) => {
        if (v && typeof v === 'object') {
          const o = v as Record<string, unknown>
          if ('result' in o) return o.result
          if ('text' in o) return o.text
          if ('richText' in o && Array.isArray(o.richText)) return (o.richText as Array<{ text: string }>).map((r) => r.text).join('')
        }
        return v
      })
      linhas.push(valores)
    })
    const lido = converter(linhas, arquivo.name)
    if (lido?.linhas.length) return lido
  }
  return null
}

/** Sobe o relatório de estoque do SAP (Excel .xlsx ou CSV/TXT exportado) e atualiza o saldo dos materiais. */
export function ImportarSap() {
  const [lido, setLido] = useState<Lido | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [completo, setCompleto] = useState(false)
  const [resultado, setResultado] = useState<ResultadoSap>(null)
  const [lendo, setLendo] = useState(false)
  const [enviando, iniciar] = useTransition()

  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="sap-arquivo">
          Relatório do SAP (Excel .xlsx, ou CSV/TXT exportado)
        </label>
        <input
          id="sap-arquivo"
          className="input w-full pt-2"
          type="file"
          accept=".xlsx,.csv,.txt"
          onChange={async (e) => {
            const arquivo = e.target.files?.[0]
            setLido(null)
            setErro(null)
            setResultado(null)
            if (!arquivo) return
            setLendo(true)
            try {
              const r = await lerArquivo(arquivo)
              if (!r || !r.linhas.length)
                setErro('Não achei as colunas de código e quantidade. O cabeçalho precisa ter algo como "Material"/"Código" e "Utilização livre"/"Quantidade".')
              else setLido(r)
            } catch {
              setErro('Não consegui ler o arquivo. Se for .xls antigo, salve como .xlsx e tente de novo.')
            } finally {
              setLendo(false)
            }
          }}
        />
      </div>
      {lendo && <p className="text-sm text-muted">Lendo o arquivo…</p>}
      {erro && <p className="text-sm text-crit-ink">{erro}</p>}
      {lido && (
        <div className="space-y-3 rounded-xl bg-surface-2 p-3 text-sm">
          <p className="text-ink">
            <b>{lido.linhas.length.toLocaleString('pt-BR')}</b> linhas com código e quantidade
            {lido.ignoradas ? `, ${lido.ignoradas.toLocaleString('pt-BR')} ignoradas (sem código ou quantidade)` : ''}. Colunas usadas:{' '}
            {lido.colunas.join(' · ')}.
          </p>
          <ul className="space-y-0.5 text-xs text-ink-2">
            {lido.linhas.slice(0, 5).map((l, i) => (
              <li key={i} className="codigo truncate">
                {l.codigo} · {l.descricao ?? '—'} · {l.quantidade.toLocaleString('pt-BR')} {l.unidade ?? ''}
                {l.deposito ? ` · dep. ${l.deposito}` : ''}
              </li>
            ))}
          </ul>
          <label className="flex items-start gap-2 text-ink">
            <input type="checkbox" className="mt-0.5" checked={completo} onChange={(e) => setCompleto(e.target.checked)} />
            <span>
              É o relatório <b>completo</b> do estoque. O material do catálogo que não estiver nele fica com saldo zero no SAP. Deixe desmarcado se for só uma
              parte.
            </span>
          </label>
          <button
            className="btn btn-primary"
            disabled={enviando}
            onClick={() =>
              iniciar(async () => {
                const r = await importarSap(lido.linhas, completo, lido.arquivo)
                setResultado(r)
                if (r?.ok) setLido(null)
              })
            }
          >
            <FileUp className="size-4" aria-hidden /> {enviando ? 'Importando…' : 'Importar saldo do SAP'}
          </button>
        </div>
      )}
      {resultado?.erro && <p className="text-sm text-crit-ink">{resultado.erro}</p>}
      {resultado?.ok && (
        <p className="text-sm text-good-ink">
          Importado: {resultado.codigos?.toLocaleString('pt-BR')} códigos ({resultado.linhas?.toLocaleString('pt-BR')} linhas). {resultado.materiaisAtualizados}{' '}
          materiais do catálogo tiveram o saldo atualizado.
        </p>
      )}
    </div>
  )
}
