'use client'

import { useMemo, useState } from 'react'
import { Printer, Search } from 'lucide-react'
import { svg128 } from '@/lib/code128'
import { normal } from '@/lib/leitura-sap'

export type ItemEtiqueta = { id: number; nome: string; codigo: string }

function Etiqueta({ item }: { item: ItemEtiqueta }) {
  const b = useMemo(() => svg128(item.codigo), [item.codigo])
  return (
    <div className="etiqueta flex flex-col items-center justify-center gap-1.5 border border-black px-3 py-3 text-center text-black">
      <p className="line-clamp-2 text-[11px] leading-tight font-bold uppercase">{item.nome}</p>
      <svg
        viewBox={`0 0 ${b.largura} ${b.altura}`}
        className="h-12 w-auto max-w-full"
        role="img"
        aria-label={`Código de barras ${item.codigo}`}
        shapeRendering="crispEdges"
      >
        <path d={b.caminho} fill="#000" />
      </svg>
      <p className="text-xs font-bold tracking-wide">{item.codigo}</p>
    </div>
  )
}

/** Escolhe os produtos e imprime etiquetas no modelo do quartinho: nome em cima, Code 128 com o código, número embaixo. */
export function Etiquetas({ itens }: { itens: ItemEtiqueta[] }) {
  const [busca, setBusca] = useState('')
  const [marcados, setMarcados] = useState<Set<number>>(() => new Set(itens.map((i) => i.id)))
  const visiveis = useMemo(() => {
    const t = normal(busca)
    return t ? itens.filter((i) => normal(i.nome).includes(t) || i.codigo.includes(t)) : itens
  }, [busca, itens])
  const escolhidos = itens.filter((i) => marcados.has(i.id))
  const marcar = (ids: number[], sim: boolean) =>
    setMarcados((m) => {
      const n = new Set(m)
      for (const id of ids) {
        if (sim) n.add(id)
        else n.delete(id)
      }
      return n
    })

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input
              className="input pl-10"
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Filtrar por nome ou código…"
              aria-label="Filtrar"
            />
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              marcar(
                visiveis.map((i) => i.id),
                true,
              )
            }
          >
            Marcar {busca ? 'filtrados' : 'todos'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              marcar(
                visiveis.map((i) => i.id),
                false,
              )
            }
          >
            Desmarcar {busca ? 'filtrados' : 'todos'}
          </button>
          <button type="button" className="btn btn-primary" disabled={!escolhidos.length} onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden /> Imprimir {escolhidos.length} {escolhidos.length === 1 ? 'etiqueta' : 'etiquetas'}
          </button>
        </div>
        <ul className="grid max-h-72 gap-x-4 overflow-y-auto sm:grid-cols-2">
          {visiveis.map((i) => (
            <li key={i.id}>
              <label className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                <input type="checkbox" className="size-4 accent-accent" checked={marcados.has(i.id)} onChange={(e) => marcar([i.id], e.target.checked)} />
                <span className="min-w-0 flex-1 truncate">{i.nome}</span>
                <span className="codigo text-xs text-muted">{i.codigo}</span>
              </label>
            </li>
          ))}
          {!visiveis.length && <li className="py-2 text-sm text-muted">Nenhum produto com esse filtro.</li>}
        </ul>
        <p className="text-xs text-muted">
          Folha A4, 2 colunas. Na janela de impressão, use escala 100% (sem &quot;ajustar à página&quot;) para o leitor ler bem; papel adesivo ou plastificar
          ajuda a durar.
        </p>
      </div>

      <div className="imprimir">
        <div className="grid grid-cols-2 gap-x-2 bg-white p-2 print:p-0">
          {escolhidos.map((i) => (
            <Etiqueta key={i.id} item={i} />
          ))}
        </div>
      </div>
    </div>
  )
}
