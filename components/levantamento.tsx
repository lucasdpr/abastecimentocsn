'use client'

import { useState, useTransition } from 'react'
import { enviarLevantamento, type ResultadoLevantamento } from '@/app/(app)/materiais/acoes'
import { lerLevantamento, type LinhaLevantamento } from '@/lib/leitura-levantamento'
import { linhasDeTexto, matrizDaPlanilha } from '@/lib/leitura-sap'

type Lido = { arquivo: string; linhas: LinhaLevantamento[]; colunas: string[] }

async function lerArquivo(arquivo: File): Promise<Lido | null> {
  if (/\.(csv|txt)$/i.test(arquivo.name)) {
    const r = lerLevantamento(linhasDeTexto(await arquivo.text()))
    return r ? { arquivo: arquivo.name, ...r } : null
  }
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await arquivo.arrayBuffer())
  for (const ws of wb.worksheets) {
    const r = lerLevantamento(matrizDaPlanilha(ws))
    if (r?.linhas.length) return { arquivo: arquivo.name, ...r }
  }
  return null
}

/** Sobe a planilha de levantamento preenchida: mostra o que vai mudar e só grava quando confirmar. */
export function SubirLevantamento() {
  const [lido, setLido] = useState<Lido | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [resultado, setResultado] = useState<ResultadoLevantamento>(null)
  const [lendo, setLendo] = useState(false)
  const [envio, setEnvio] = useState(0)
  const [enviando, iniciar] = useTransition()
  const conferencia = resultado?.conferencia
  const gravado = resultado?.gravado

  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="lev-arquivo">
          Planilha preenchida (.xlsx)
        </label>
        <input
          id="lev-arquivo"
          key={envio}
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
              if (!r || !r.linhas.length) {
                setErro('Não achei a coluna ID com Código SAP, Prateleira ou Contado. Use a planilha baixada aqui, sem apagar o cabeçalho.')
                return
              }
              setLido(r)
              iniciar(async () => setResultado(await enviarLevantamento(r.linhas, false, r.arquivo)))
            } catch {
              setErro('Não consegui ler o arquivo. Se for .xls antigo, salve como .xlsx e tente de novo.')
            } finally {
              setLendo(false)
            }
          }}
        />
      </div>
      {(lendo || (enviando && !conferencia)) && <p className="text-sm text-muted">Lendo e comparando com o app…</p>}
      {erro && <p className="text-sm text-crit-ink">{erro}</p>}
      {resultado?.erro && <p className="text-sm text-crit-ink">{resultado.erro}</p>}

      {gravado ? (
        <div className="space-y-2 rounded-xl bg-good-soft p-3 text-sm text-good-ink">
          <p>
            Gravado: <b>{gravado.mudancas}</b> {gravado.mudancas === 1 ? 'mudança' : 'mudanças'} em <b>{gravado.materiais}</b>{' '}
            {gravado.materiais === 1 ? 'material' : 'materiais'}.
          </p>
          {!!gravado.avisos.length && (
            <div className="text-xs text-warn-ink">
              <p>Ficaram de fora por conflito de código:</p>
              <ul className="list-disc space-y-1 pl-5">
                {gravado.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        lido &&
        conferencia && (
          <div className="space-y-3 rounded-xl bg-surface-2 p-3 text-sm">
            <p className="text-ink">
              {lido.linhas.length.toLocaleString('pt-BR')} linhas lidas ({lido.colunas.join(', ')}).{' '}
              {conferencia.mudancas.length ? (
                <>
                  <b>{conferencia.mudancas.length}</b> {conferencia.mudancas.length === 1 ? 'mudança' : 'mudanças'} para gravar:
                </>
              ) : (
                'Nada novo para gravar: as células preenchidas já estão iguais no app.'
              )}
              {conferencia.naoEncontrados ? ` ${conferencia.naoEncontrados} ID(s) não existem mais no app e foram ignorados.` : ''}
            </p>
            {!!conferencia.mudancas.length && (
              <div className="max-h-80 overflow-auto rounded-lg border border-line bg-surface">
                <table className="tabela">
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th>Campo</th>
                      <th>Antes</th>
                      <th>Fica</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conferencia.mudancas.map((m, i) => (
                      <tr key={i}>
                        <td className="max-w-64 truncate">
                          <span className="codigo text-xs text-muted">#{m.id}</span> {m.nome ?? 'sem nome'}
                        </td>
                        <td className="whitespace-nowrap">{m.campo}</td>
                        <td className="codigo text-muted">{m.de ?? '—'}</td>
                        <td className="codigo font-semibold text-ink">{m.para}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!!conferencia.avisos.length && (
              <ul className="list-disc space-y-1 pl-5 text-xs text-warn-ink">
                {conferencia.avisos.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            )}
            {!!conferencia.mudancas.length && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={enviando}
                onClick={() =>
                  iniciar(async () => {
                    const r = await enviarLevantamento(lido.linhas, true, lido.arquivo)
                    setResultado(r)
                    if (r?.gravado) setEnvio((n) => n + 1)
                  })
                }
              >
                {enviando ? 'Gravando…' : `Gravar ${conferencia.mudancas.length} ${conferencia.mudancas.length === 1 ? 'mudança' : 'mudanças'}`}
              </button>
            )}
          </div>
        )
      )}
    </div>
  )
}
