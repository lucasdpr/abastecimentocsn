'use client'

import { useActionState } from 'react'
import { Download } from 'lucide-react'
import { baixarFotosInventario } from '@/app/(app)/materiais/acoes'

/** Botão do administrador para trazer as fotos do Inventário GMLC 360 (em lotes, até acabar). */
export function BaixarFotos({ pendentes }: { pendentes: number }) {
  const [estado, acao, pendente] = useActionState(baixarFotosInventario, null)
  const faltam = estado?.faltam ?? pendentes
  if (faltam === 0 && !estado) return null
  return (
    <form action={acao} className="flex flex-wrap items-center gap-3">
      {faltam > 0 && (
        <button className="btn" disabled={pendente}>
          <Download className="size-4" aria-hidden />
          {pendente ? 'Baixando…' : `Baixar fotos do inventário (${faltam})`}
        </button>
      )}
      {estado?.ok && (
        <span className="text-xs text-muted">
          {estado.baixadas} baixadas{faltam > 0 ? `, faltam ${faltam}: clique de novo` : ', todas as fotos estão no banco'}.
          {!!estado.erros?.length && <span className="text-crit-ink"> {estado.erros.length} com erro: {estado.erros.slice(0, 3).join('; ')}</span>}
        </span>
      )}
      {estado?.erro && <span className="text-xs text-crit-ink">{estado.erro}</span>}
    </form>
  )
}
