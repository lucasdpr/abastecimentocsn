'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { Printer, Search, Trash2 } from 'lucide-react'
import { acaoPedido, buscarParaPedido, enviarPedido } from '@/app/(app)/pedidos/acoes'

type Achado = Awaited<ReturnType<typeof buscarParaPedido>>[number]
type Item = { chave: string; material_id: number | null; codigo_sap: string | null; descricao: string; quantidade: string; unidade: string }

/** Montar o pedido: busca no catálogo (nome, código ou onde usa) ou item livre, com quantidade. */
export function NovoPedido() {
  const [itens, setItens] = useState<Item[]>([])
  const [termo, setTermo] = useState('')
  const [achados, setAchados] = useState<Achado[]>([])
  const [destino, setDestino] = useState('')
  const [observacao, setObservacao] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [buscando, iniciarBusca] = useTransition()
  const [enviando, iniciarEnvio] = useTransition()
  const ultimaBusca = useRef(0)

  useEffect(() => {
    const t = termo.trim()
    if (t.length < 2) {
      setAchados([])
      return
    }
    const minha = ++ultimaBusca.current
    const espera = setTimeout(() => {
      iniciarBusca(async () => {
        const r = await buscarParaPedido(t)
        if (minha === ultimaBusca.current) setAchados(r)
      })
    }, 250)
    return () => clearTimeout(espera)
  }, [termo])

  const adicionar = (i: Omit<Item, 'chave' | 'quantidade'>) => {
    setItens((atual) => [...atual, { ...i, quantidade: '1', chave: `${Date.now()}-${atual.length}` }])
    setTermo('')
    setAchados([])
  }
  const mudar = (chave: string, campo: keyof Item, valor: string) => setItens((a) => a.map((i) => (i.chave === chave ? { ...i, [campo]: valor } : i)))

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4 md:p-5">
        <label className="label" htmlFor="p-busca">
          Procurar material (nome, código SAP ou onde usa)
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted" aria-hidden />
          <input
            id="p-busca"
            className="input pl-9"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            placeholder="Ex.: papel higiênico, 1205096, rolamento"
            autoComplete="off"
          />
        </div>
        {buscando && <p className="text-xs text-muted">Procurando…</p>}
        {achados.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {achados.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2"
                  onClick={() => adicionar({ material_id: a.id, codigo_sap: a.codigo_sap, descricao: a.nome ?? '', unidade: a.unidade ?? '' })}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-ink">{a.nome}</span>
                    <span className="codigo block text-xs text-muted">{a.codigo_sap ? `SAP ${a.codigo_sap}` : 'sem código SAP'}</span>
                  </span>
                  {a.saldo_sap != null && (
                    <span className="shrink-0 text-xs text-muted">
                      SAP: {Number(a.saldo_sap).toLocaleString('pt-BR')} {a.unidade ?? ''}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {termo.trim().length >= 2 && !buscando && (
          <button type="button" className="btn btn-sm" onClick={() => adicionar({ material_id: null, codigo_sap: null, descricao: termo.trim(), unidade: '' })}>
            Não achei: pedir &quot;{termo.trim()}&quot; assim mesmo
          </button>
        )}
      </div>

      <div className="card p-4 md:p-5">
        <h2 className="mb-3 text-[15px] font-semibold text-ink">Itens do pedido ({itens.length})</h2>
        {itens.length ? (
          <ul className="space-y-2">
            {itens.map((i) => (
              <li key={i.chave} className="grid grid-cols-[1fr_5.5rem_4.5rem_auto] items-end gap-2">
                <div className="min-w-0">
                  <input className="input" value={i.descricao} onChange={(e) => mudar(i.chave, 'descricao', e.target.value)} aria-label="Descrição" />
                  <span className="codigo mt-0.5 block text-xs text-muted">{i.codigo_sap ? `SAP ${i.codigo_sap}` : 'sem código SAP'}</span>
                </div>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step="any"
                  value={i.quantidade}
                  onChange={(e) => mudar(i.chave, 'quantidade', e.target.value)}
                  aria-label="Quantidade"
                />
                <input className="input" value={i.unidade} onChange={(e) => mudar(i.chave, 'unidade', e.target.value)} placeholder="un" aria-label="Unidade" />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm mb-1"
                  onClick={() => setItens((a) => a.filter((x) => x.chave !== i.chave))}
                  aria-label="Tirar item"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Procure acima e toque no material para colocar no pedido.</p>
        )}
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-2 md:p-5">
        <div>
          <label className="label" htmlFor="p-destino">
            Para onde vai (ordem, centro de custo ou equipamento)
          </label>
          <input id="p-destino" className="input" value={destino} onChange={(e) => setDestino(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="p-obs">
            Observação
          </label>
          <input id="p-obs" className="input" value={observacao} onChange={(e) => setObservacao(e.target.value)} />
        </div>
      </div>

      {erro && <p className="text-sm text-crit-ink">{erro}</p>}
      <button
        className="btn btn-primary"
        disabled={enviando || !itens.length}
        onClick={() =>
          iniciarEnvio(async () => {
            setErro(null)
            const r = await enviarPedido({
              destino,
              observacao,
              itens: itens.map((i) => ({
                material_id: i.material_id,
                codigo_sap: i.codigo_sap,
                descricao: i.descricao,
                quantidade: Number(i.quantidade.replace(',', '.')),
                unidade: i.unidade || null,
              })),
            })
            if (r?.erro) setErro(r.erro)
          })
        }
      >
        {enviando ? 'Enviando…' : 'Enviar pedido'}
      </button>
    </div>
  )
}

/** Ações do abastecimento num pedido. */
export function AcoesPedido({ id, status }: { id: number; status: string }) {
  const [estado, acao, salvando] = useActionState(acaoPedido, null)
  const aberto = status === 'aberta' || status === 'reservada'
  return (
    <div className="space-y-3">
      {aberto ? (
        <>
          <form action={acao} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="acao" value="reserva" />
            <div className="min-w-40 flex-1">
              <label className="label" htmlFor="a-reserva">
                Nº da reserva no SAP
              </label>
              <input id="a-reserva" className="input" name="valor" inputMode="numeric" placeholder="O robô preenche sozinho; digite se precisar" />
            </div>
            <button className="btn" disabled={salvando}>
              Salvar reserva
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            <form action={acao}>
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="acao" value="retirada" />
              <button className="btn" disabled={salvando}>
                Marcar como retirado
              </button>
            </form>
            <form action={acao} className="flex flex-wrap gap-2">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="acao" value="cancelar" />
              <input className="input w-56" name="valor" placeholder="Motivo do cancelamento" />
              <button className="btn text-crit-ink" disabled={salvando}>
                Cancelar pedido
              </button>
            </form>
          </div>
        </>
      ) : (
        <form action={acao}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="acao" value="reabrir" />
          <button className="btn" disabled={salvando}>
            Reabrir pedido
          </button>
        </form>
      )}
      {estado?.erro && <p className="text-sm text-crit-ink">{estado.erro}</p>}
      {estado?.ok && <p className="text-sm text-good-ink">Salvo.</p>}
    </div>
  )
}

export function ImprimirFolha() {
  return (
    <button type="button" className="btn print:hidden" onClick={() => window.print()}>
      <Printer className="size-4" aria-hidden /> Imprimir folha de retirada
    </button>
  )
}
