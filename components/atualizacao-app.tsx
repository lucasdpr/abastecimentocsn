'use client'

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'

const INTERVALO = 5 * 60 * 1000

/**
 * Mostra o botão flutuante "Atualizar" quando sai versão nova do app.
 * A detecção compara a versão com que esta tela abriu com a publicada agora (/api/versao):
 * o service worker não serve para isso, porque o arquivo dele não muda a cada deploy.
 * A troca só acontece quando a pessoa clica — nunca sozinha, para não recarregar no meio de um trabalho.
 */
export function AtualizacaoApp({ versao }: { versao: string }) {
  const [nova, setNova] = useState(false)
  const [atualizando, setAtualizando] = useState(false)

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return
    // O service worker continua registrado para o app instalável, a página offline e as notificações.
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})

    let ultimaConferencia = 0
    async function conferir() {
      if (document.visibilityState !== 'visible' || Date.now() - ultimaConferencia < 30_000) return
      ultimaConferencia = Date.now()
      try {
        const r = await fetch('/api/versao', { cache: 'no-store' })
        if (!r.ok) return
        const { versao: publicada } = (await r.json()) as { versao?: string }
        if (publicada && publicada !== 'dev' && publicada !== versao) setNova(true)
      } catch {
        /* sem internet: confere de novo depois */
      }
    }

    const intervalo = setInterval(conferir, INTERVALO)
    // Ao voltar para o app (trocou de aba, desbloqueou o celular) confere na hora.
    document.addEventListener('visibilitychange', conferir)
    window.addEventListener('focus', conferir)
    window.addEventListener('online', conferir)
    conferir()
    return () => {
      clearInterval(intervalo)
      document.removeEventListener('visibilitychange', conferir)
      window.removeEventListener('focus', conferir)
      window.removeEventListener('online', conferir)
    }
  }, [versao])

  if (!nova) return null

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-20 z-40 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-lg sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-80 print:hidden"
    >
      <span className="text-sm text-ink">Nova versão disponível</span>
      <button
        className="btn btn-primary btn-sm shrink-0"
        disabled={atualizando}
        onClick={async () => {
          setAtualizando(true)
          try {
            const registro = await navigator.serviceWorker?.getRegistration()
            await registro?.update()
          } catch {
            /* segue para recarregar mesmo assim */
          }
          window.location.reload()
        }}
      >
        <RefreshCw className={atualizando ? 'size-3.5 animate-spin' : 'size-3.5'} aria-hidden />
        {atualizando ? 'Atualizando…' : 'Atualizar'}
      </button>
    </div>
  )
}
