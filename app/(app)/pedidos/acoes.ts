'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { exigirUsuario, pode } from '@/lib/auth'
import { atualizarPedido, buscarMateriaisPedido, criarPedido, detalhePedido, numeroSol, type ItemPedido } from '@/lib/pedidos'
import { enviarPushPerfis, enviarPushUsuario } from '@/lib/push'

export type EstadoPedido = { ok?: boolean; erro?: string } | null

export async function buscarParaPedido(termo: string) {
  await exigirUsuario()
  return buscarMateriaisPedido(String(termo ?? '').slice(0, 80))
}

/** Qualquer pessoa logada faz pedido; vai direto para a fila do abastecimento (sem aprovação, por enquanto). */
export async function enviarPedido(dados: { destino: string; observacao: string; itens: ItemPedido[] }): Promise<EstadoPedido> {
  const usuario = await exigirUsuario()
  let id = 0
  try {
    id = await criarPedido(
      { destino: dados.destino, observacao: dados.observacao, itens: Array.isArray(dados.itens) ? dados.itens : [] },
      { id: usuario.id, nome: usuario.matricula ? `${usuario.nome} (${usuario.matricula})` : usuario.nome },
    )
    revalidatePath('/pedidos')
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Falha ao enviar o pedido.' }
  }
  after(() =>
    enviarPushPerfis(['admin', 'abastecimento'], {
      titulo: `Pedido novo ${numeroSol(id)}`,
      corpo: `${usuario.nome} pediu ${dados.itens.length} ${dados.itens.length === 1 ? 'item' : 'itens'}. Criar a reserva no SAP com ${numeroSol(id)} no texto.`,
      url: `/pedidos/${id}`,
      tag: `pedido-${id}`,
    }).catch(() => {}),
  )
  redirect(`/pedidos/${id}`)
}

/** Abastecimento: digitar a reserva (sem esperar o robô), dar como retirado, cancelar ou reabrir. */
export async function acaoPedido(_anterior: EstadoPedido, form: FormData): Promise<EstadoPedido> {
  await exigirUsuario(pode.editar)
  const id = Number(form.get('id'))
  const acao = String(form.get('acao')) as 'reserva' | 'retirada' | 'cancelar' | 'reabrir'
  if (!Number.isInteger(id) || !['reserva', 'retirada', 'cancelar', 'reabrir'].includes(acao)) return { erro: 'Ação inválida.' }
  try {
    await atualizarPedido(id, acao, String(form.get('valor') ?? ''))
    revalidatePath(`/pedidos/${id}`)
    revalidatePath('/pedidos')
    const d = await detalhePedido(id)
    if (d?.pedido.usuario_id && acao !== 'reabrir') {
      const textos = { reserva: `Reserva ${d.pedido.reserva} criada no SAP.`, retirada: 'Material entregue.', cancelar: 'O pedido foi cancelado.' }
      after(() =>
        enviarPushUsuario(d.pedido.usuario_id!, { titulo: `Pedido ${numeroSol(id)}`, corpo: textos[acao], url: `/pedidos/${id}`, tag: `pedido-${id}` }).catch(
          () => {},
        ),
      )
    }
    return { ok: true }
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Falha ao atualizar o pedido.' }
  }
}
