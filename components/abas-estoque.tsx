import Link from 'next/link'
import { comEstoque, DESCRICAO_ESTOQUE, ESTOQUES, type Estoque } from '@/lib/estoques'
import { cn } from '@/lib/utils'

/** Abas Quartinho | Jato no topo das páginas do Consumo. Cada estoque tem seus produtos, saldo e histórico. */
export function AbasEstoque({ caminho, atual }: { caminho: string; atual: Estoque }) {
  return (
    <nav aria-label="Estoque" className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-surface-3 p-1 sm:inline-grid sm:min-w-96 print:hidden">
      {(Object.keys(ESTOQUES) as Estoque[]).map((e) => (
        <Link
          key={e}
          href={comEstoque(caminho, e)}
          aria-current={e === atual ? 'page' : undefined}
          className={cn('rounded-lg px-3 py-2 text-center transition-colors', e === atual ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink')}
        >
          <span className="block text-sm font-semibold">{ESTOQUES[e]}</span>
          <span className="block text-[11px] text-muted">{DESCRICAO_ESTOQUE[e]}</span>
        </Link>
      ))}
    </nav>
  )
}
