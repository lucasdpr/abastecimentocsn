import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Cabecalho, Painel, Selo } from '@/components/ui'
import { AcoesPedido, ImprimirFolha } from '@/components/pedido'
import { exigirUsuario, pode } from '@/lib/auth'
import { data, dataHora, numero } from '@/lib/formato'
import { detalhePedido, numeroSol, STATUS_PEDIDO, type StatusPedido } from '@/lib/pedidos'

export const metadata = { title: 'Pedido' }

const TOM: Record<StatusPedido, 'alerta' | 'info' | 'bom' | 'neutro'> = { aberta: 'alerta', reservada: 'info', retirada: 'bom', cancelada: 'neutro' }

export default async function PaginaPedido({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirUsuario()
  const { id } = await params
  const n = Number(id)
  if (!Number.isInteger(n) || n <= 0) notFound()
  const d = await detalhePedido(n)
  if (!d) notFound()
  const { pedido: p, itens, reservas } = d
  const abastecimento = pode.editar(usuario)
  if (!abastecimento && p.usuario_id !== usuario.id && !pode.verGestao(usuario)) notFound()
  const sol = numeroSol(p.id)

  return (
    <>
      <Link href="/pedidos" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> Pedidos
      </Link>
      <div className="space-y-4">
        <div className="imprimir space-y-4">
          <Cabecalho
            sobre="Pedido de material"
            titulo={sol}
            descricao={`${p.solicitante} · ${dataHora(p.criado_em)}${p.destino ? ` · para ${p.destino}` : ''}`}
            acoes={
              <div className="flex flex-wrap items-center gap-2">
                <Selo tom={TOM[p.status]}>{STATUS_PEDIDO[p.status]}</Selo>
                <ImprimirFolha />
              </div>
            }
          />
          {p.status === 'aberta' && abastecimento && (
            <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-ink print:hidden">
              Crie a reserva no SAP e escreva <b className="codigo">{sol}</b> no texto da reserva. Na próxima rodada do robô, o app liga a reserva a este
              pedido.
            </p>
          )}
          <Painel titulo={`Itens (${itens.length})`} corpo="tabela">
            <div className="overflow-x-auto">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th>Código SAP</th>
                    <th className="text-right">Quantidade</th>
                    <th className="text-right print:hidden">Saldo no SAP</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((i) => (
                    <tr key={i.id}>
                      <td className="text-ink">
                        {i.material_id ? (
                          <Link href={`/materiais/${i.material_id}`} className="hover:underline">
                            {i.descricao}
                          </Link>
                        ) : (
                          i.descricao
                        )}
                      </td>
                      <td className="codigo text-xs">{i.codigo_sap ?? '—'}</td>
                      <td className="text-right font-semibold">
                        {numero(i.quantidade)} {i.unidade ?? ''}
                      </td>
                      <td className="text-right text-muted print:hidden">{i.saldo_sap == null ? '—' : numero(i.saldo_sap)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Painel>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted">Reserva no SAP</dt>
              <dd className="codigo text-ink">{p.reserva ?? 'ainda não criada'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Observação</dt>
              <dd className="text-ink">{p.observacao ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Atualizado</dt>
              <dd className="text-ink">{dataHora(p.atualizado_em)}</dd>
            </div>
          </dl>
          {p.motivo_cancelamento && <p className="text-sm text-crit-ink">Cancelado: {p.motivo_cancelamento}</p>}
          {/* Só na folha impressa: campos para assinar na retirada. */}
          <div className="hidden grid-cols-2 gap-8 pt-10 text-sm print:grid">
            <div className="border-t border-ink pt-1">Retirado por (nome e matrícula)</div>
            <div className="border-t border-ink pt-1">Entregue por / data</div>
          </div>
        </div>

        {reservas.length > 0 && (
          <Painel titulo="Reserva no SAP (do robô)" descricao="Itens da MB24 ligados a este pedido pelo número no texto da reserva." corpo="tabela">
            <div className="overflow-x-auto">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Reserva / item</th>
                    <th>Material</th>
                    <th className="text-right">Qtd.</th>
                    <th>Necessidade</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {reservas.map((r) => (
                    <tr key={`${r.reserva}-${r.item}`}>
                      <td className="codigo text-xs">
                        {r.reserva} / {r.item}
                      </td>
                      <td>
                        {r.descricao ?? '—'} <span className="codigo text-xs text-muted">{r.codigo}</span>
                      </td>
                      <td className="text-right">
                        {r.quantidade == null ? '—' : numero(r.quantidade)} {r.unidade ?? ''}
                      </td>
                      <td>{r.data_necessidade ? data(r.data_necessidade) : '—'}</td>
                      <td>
                        {r.eliminado ? <Selo tom="neutro">Eliminado</Selo> : r.baixado ? <Selo tom="bom">Baixado (RGF)</Selo> : <Selo tom="info">Aberto</Selo>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Painel>
        )}

        {abastecimento && (
          <Painel titulo="Abastecimento" descricao="Normalmente o robô faz isto sozinho. Use se precisar resolver na mão.">
            <AcoesPedido id={p.id} status={p.status} />
          </Painel>
        )}
      </div>
    </>
  )
}
