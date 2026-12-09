import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Cabecalho } from '@/components/ui'
import { NovoPedido } from '@/components/pedido'
import { exigirUsuario } from '@/lib/auth'

export const metadata = { title: 'Novo pedido' }

export default async function PaginaNovoPedido() {
  await exigirUsuario()
  return (
    <>
      <Link href="/pedidos" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Pedidos
      </Link>
      <Cabecalho
        titulo="Novo pedido de material"
        descricao="O pedido recebe um número (SOL-0001) e vai para o abastecimento, que cria a reserva no SAP. Você acompanha por aqui e recebe aviso no celular."
      />
      <NovoPedido />
    </>
  )
}
