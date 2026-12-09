'use client'

import { useState, useTransition } from 'react'
import { FileUp } from 'lucide-react'
import { importarSap, type ResultadoSap } from '@/app/(app)/materiais/acoes'
import { lerEstoque, linhasDeTexto, matrizDaPlanilha, type LinhaEstoque } from '@/lib/leitura-sap'

type Lido = { arquivo: string; linhas: LinhaEstoque[]; colunas: string[]; ignoradas: number }

async function lerArquivo(arquivo: File): Promise<Lido | null> {
  if (/\.(csv|txt)$/i.test(arquivo.name)) {
    const r = lerEstoque(linhasDeTexto(await arquivo.text()))
    return r ? { arquivo: arquivo.name, ...r } : null
  }
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await arquivo.arrayBuffer())
  for (const ws of wb.worksheets) {
    const r = lerEstoque(matrizDaPlanilha(ws))
    if (r?.linhas.length) return { arquivo: arquivo.name, ...r }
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
                {l.preco != null ? ` · R$ ${l.preco.toLocaleString('pt-BR')} cada` : ''}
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
