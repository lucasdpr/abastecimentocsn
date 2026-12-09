import Link from 'next/link'
import { Plus } from 'lucide-react'
import { Cabecalho, Filtros, Selo, Vazio } from '@/components/ui'
import { exigirUsuario, pode } from '@/lib/auth'
import { dataHora } from '@/lib/formato'
import { listarPedidos, numeroSol, STATUS_PEDIDO, type StatusPedido } from '@/lib/pedidos'

export const metadata = { title: 'Pedidos de material' }

const TOM: Record<StatusPedido, 'alerta' | 'info' | 'bom' | 'neutro'> = { aberta: 'alerta', reservada: 'info', retirada: 'bom', cancelada: 'neutro' }

export default async function PaginaPedidos({ searchParams }: { searchParams: Promise<{ status?: string; meus?: string }> }) {
  const usuario = await exigirUsuario()
  const sp = await searchParams
  const abastecimento = pode.editar(usuario)
  // Abastecimento vê a fila de todos; os outros veem os próprios pedidos.
  const so_meus = !abastecimento || sp.meus === '1'
  const pedidos = await listarPedidos({ usuarioId: so_meus ? usuario.id : undefined, status: sp.status })

  return (
    <>
      <Cabecalho
        titulo="Pedidos de material"
        descricao={
          abastecimento
            ? 'Fila de pedidos: crie a reserva no SAP com o número do pedido (SOL-0001) no texto da reserva. O robô liga a reserva ao pedido e acompanha a baixa.'
            : 'Peça material pelo app e acompanhe: reserva criada no SAP e retirada.'
        }
        acoes={
          <Link href="/pedidos/novo" className="btn btn-primary">
            <Plus className="size-4" aria-hidden /> Novo pedido
          </Link>
        }
      />
      <div className="mb-4 space-y-3">
        <Filtros
          base="/pedidos"
          parametros={{ status: sp.status, meus: sp.meus }}
          chave="status"
          opcoes={[{ valor: '', rotulo: 'Todos' }, ...(Object.keys(STATUS_PEDIDO) as StatusPedido[]).map((s) => ({ valor: s, rotulo: STATUS_PEDIDO[s] }))]}
        />
        {abastecimento && (
          <Filtros
            base="/pedidos"
            parametros={{ status: sp.status, meus: sp.meus }}
            chave="meus"
            opcoes={[
              { valor: '', rotulo: 'Fila de todos' },
              { valor: '1', rotulo: 'Só os meus' },
            ]}
          />
        )}
      </div>
      {!pedidos.length ? (
        <Vazio
          texto="Nenhum pedido aqui."
          acao={
            <Link href="/pedidos/novo" className="btn">
              Fazer um pedido
            </Link>
          }
        />
      ) : (
        <ul className="card divide-y divide-line">
          {pedidos.map((p) => (
            <li key={p.id}>
              <Link href={`/pedidos/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-2 md:px-5">
                <span className="codigo w-20 font-semibold text-ink">{numeroSol(p.id)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">
                    {p.resumo}
                    {p.itens > 3 ? ` e mais ${p.itens - 3}` : ''}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {p.solicitante} · {dataHora(p.criado_em)}
                    {p.destino ? ` · ${p.destino}` : ''}
                    {p.reserva ? ` · reserva ${p.reserva}` : ''}
                  </span>
                </span>
                <Selo tom={TOM[p.status]} icone={false}>
                  {STATUS_PEDIDO[p.status]}
                </Selo>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
