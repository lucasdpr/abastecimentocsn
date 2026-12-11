'use client'

import { useState, useTransition } from 'react'
import { desfazerBipe } from '@/app/(app)/consumo/acoes'

/** Desfaz um movimento do histórico (devolve o saldo). */
export function DesfazerMovimento({ id }: { id: number }) {
  const [ocupado, iniciar] = useTransition()
  const [erro, setErro] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={ocupado}
        onClick={() => {
          if (!confirm('Desfazer este movimento? O estoque volta como estava.')) return
          iniciar(async () => {
            const r = await desfazerBipe(id)
            if (!r.ok) setErro(r.erro ?? 'Falha ao desfazer.')
          })
        }}
      >
        {ocupado ? '…' : 'Desfazer'}
      </button>
      {erro && <span className="block text-xs text-crit-ink">{erro}</span>}
    </>
  )
}
