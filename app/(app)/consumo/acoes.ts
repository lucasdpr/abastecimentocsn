'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { enviarPushPerfis } from '@/lib/push'
import { exigirUsuario, pode, type Usuario } from '@/lib/auth'
import { bipar, desfazerMovimento, ProdutoNaoCadastrado, removerProduto, salvarProduto, vincularCodigo, type ResultadoBipe } from '@/lib/consumo'

const quem = (u: Usuario) => (u.matricula ? `${u.nome} (${u.matricula})` : u.nome)
const mensagem = (erro: unknown, padrao: string) => (erro instanceof Error ? erro.message : padrao)

export type RespostaBipe = { ok: true; bipe: ResultadoBipe } | { ok: false; erro: string; naoCadastrado?: boolean }

/** Todo usuário logado bipa para tirar; repor é só de quem edita o estoque. */
export async function biparProduto(codigo: string, quantidade: number, repor: boolean): Promise<RespostaBipe> {
  const usuario = await exigirUsuario()
  if (repor && !pode.editar(usuario)) return { ok: false, erro: 'Só o abastecimento repõe estoque.' }
  try {
    const bipe = await bipar(codigo, quantidade, repor, quem(usuario))
    revalidatePath('/consumo')
    // Esta baixa fez o produto chegar no mínimo: avisa o abastecimento no celular (depois de responder, sem atrasar o bipe).
    const antes = bipe.saldo - bipe.delta
    const minimo = bipe.minimo
    if (bipe.delta < 0 && minimo != null && bipe.saldo <= minimo && antes > minimo) {
      after(() =>
        enviarPushPerfis(['admin', 'abastecimento'], {
          titulo: `${bipe.nome ?? 'Produto'} chegou no mínimo`,
          corpo: `Ficou ${bipe.saldo.toLocaleString('pt-BR')} ${bipe.unidade ?? ''} (mínimo ${minimo.toLocaleString('pt-BR')}). Veja a lista de compras.`,
          url: '/consumo/compras',
          tag: `consumo-minimo-${bipe.material_id}`,
        }).catch(() => {}),
      )
    }
    return { ok: true, bipe }
  } catch (erro) {
    return {
      ok: false,
      erro: mensagem(erro, 'Falha ao registrar.'),
      naoCadastrado: erro instanceof ProdutoNaoCadastrado,
    }
  }
}

export async function desfazerBipe(movimentoId: number): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await exigirUsuario()
  try {
    await desfazerMovimento(movimentoId, quem(usuario), pode.editar(usuario))
    revalidatePath('/consumo')
    return { ok: true }
  } catch (erro) {
    return { ok: false, erro: mensagem(erro, 'Falha ao desfazer.') }
  }
}

export type EstadoProduto = { ok?: boolean; erro?: string } | null

function numeroOuNulo(v: FormDataEntryValue | null) {
  const t = String(v ?? '')
    .trim()
    .replace(',', '.')
  return t === '' ? null : Number(t)
}

export async function salvarProdutoConsumo(_anterior: EstadoProduto, form: FormData): Promise<EstadoProduto> {
  const usuario = await exigirUsuario(pode.editar)
  try {
    const id = Number(form.get('id')) || undefined
    if (form.get('remover') === '1' && id) {
      await removerProduto(id)
    } else {
      await salvarProduto(
        {
          id,
          codigo_barras: String(form.get('codigo_barras') ?? ''),
          nome: String(form.get('nome') ?? ''),
          unidade: String(form.get('unidade') ?? ''),
          saldo: numeroOuNulo(form.get('saldo')) ?? 0,
          estoque_minimo: numeroOuNulo(form.get('estoque_minimo')),
          codigo_sap: String(form.get('codigo_sap') ?? '') || null,
        },
        quem(usuario),
      )
    }
    revalidatePath('/consumo')
    return { ok: true }
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao salvar.') }
  }
}

/** Produto cadastrado sem código de barras: liga o código que acabou de ser bipado. Só quem edita o estoque. */
export async function vincularCodigoProduto(id: number, codigo: string): Promise<{ ok: boolean; erro?: string; nome?: string | null }> {
  await exigirUsuario(pode.editar)
  try {
    const nome = await vincularCodigo(Number(id), String(codigo ?? '').slice(0, 64))
    revalidatePath('/consumo')
    return { ok: true, nome }
  } catch (erro) {
    return { ok: false, erro: mensagem(erro, 'Falha ao vincular o código.') }
  }
}
