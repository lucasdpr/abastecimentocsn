'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { enviarPushPerfis } from '@/lib/push'
import { estoqueFixo, exigirUsuario, pode, type Usuario } from '@/lib/auth'
import {
  buscarPessoa,
  desfazerLote,
  desfazerMovimento,
  registrarLote,
  removerProduto,
  salvarProduto,
  vincularCodigo,
  type Pessoa,
  type ResultadoMovimento,
} from '@/lib/consumo'

import { estoqueDe } from '@/lib/estoques'

const quem = (u: Usuario) => (u.matricula ? `${u.nome} (${u.matricula})` : u.nome)
const mensagem = (erro: unknown, padrao: string) => (erro instanceof Error ? erro.message : padrao)

export type RespostaLote = { ok: true; lote: string; itens: ResultadoMovimento[] } | { ok: false; erro: string }

/** Grava a retirada (ou reposição) com os itens bipados e quem pegou/trouxe. Todo logado tira; repor é de quem edita o estoque. */
export async function confirmarLote(itens: Array<{ id: number; quantidade: number }>, repor: boolean, pessoa: Pessoa): Promise<RespostaLote> {
  const usuario = await exigirUsuario()
  const restrito = estoqueFixo(usuario)
  if (repor && !pode.editar(usuario) && !restrito) return { ok: false, erro: 'Só o abastecimento repõe estoque.' }
  try {
    if (!Array.isArray(itens) || itens.length > 200) return { ok: false, erro: 'Lista de itens inválida.' }
    const p = {
      matricula: String(pessoa?.matricula ?? '').slice(0, 30),
      nome: String(pessoa?.nome ?? '').slice(0, 120),
      gerencia: String(pessoa?.gerencia ?? '').slice(0, 60),
    }
    const r = await registrarLote(
      itens.map((i) => ({ id: Number(i.id), quantidade: Number(i.quantidade) })),
      repor,
      p,
      quem(usuario),
      restrito,
    )
    revalidatePath('/consumo')
    revalidatePath('/consumo/historico')
    // Itens que esta retirada fez chegar no mínimo: avisa o abastecimento no celular (depois de responder).
    for (const m of r.itens) {
      const antes = m.saldo - m.delta
      if (m.delta < 0 && m.minimo != null && m.saldo <= m.minimo && antes > m.minimo) {
        const minimo = m.minimo
        after(() =>
          enviarPushPerfis(['admin', 'abastecimento'], {
            titulo: `${m.nome ?? 'Produto'} chegou no mínimo`,
            corpo: `Ficou ${m.saldo.toLocaleString('pt-BR')} ${m.unidade ?? ''} (mínimo ${minimo.toLocaleString('pt-BR')}). Veja a lista de compras.`,
            url: '/consumo/compras',
            tag: `consumo-minimo-${m.material_id}`,
          }).catch(() => {}),
        )
      }
    }
    return { ok: true, ...r }
  } catch (erro) {
    return { ok: false, erro: mensagem(erro, 'Falha ao registrar.') }
  }
}

/** Nome e gerência já conhecidos desta matrícula, para preencher sozinho. */
export async function pessoaDaMatricula(matricula: string) {
  await exigirUsuario()
  try {
    return await buscarPessoa(String(matricula ?? '').slice(0, 30))
  } catch {
    return null
  }
}

/** Desfaz a retirada/reposição inteira (todos os itens do lote). */
export async function desfazerRetirada(lote: string): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await exigirUsuario()
  try {
    const restrito = estoqueFixo(usuario)
    await desfazerLote(String(lote), quem(usuario), pode.editar(usuario) || !!restrito, restrito)
    revalidatePath('/consumo')
    revalidatePath('/consumo/historico')
    return { ok: true }
  } catch (erro) {
    return { ok: false, erro: mensagem(erro, 'Falha ao desfazer.') }
  }
}

export async function desfazerBipe(movimentoId: number): Promise<{ ok: boolean; erro?: string }> {
  const usuario = await exigirUsuario()
  try {
    const restrito = estoqueFixo(usuario)
    await desfazerMovimento(movimentoId, quem(usuario), pode.editar(usuario) || !!restrito, restrito)
    revalidatePath('/consumo')
    revalidatePath('/consumo/historico')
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
  const usuario = await exigirUsuario((u) => pode.editar(u) || !!estoqueFixo(u))
  const restrito = estoqueFixo(usuario)
  try {
    const id = Number(form.get('id')) || undefined
    if (form.get('remover') === '1' && id) {
      await removerProduto(id, restrito)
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
          estoque: estoqueDe(String(form.get('estoque') ?? '')),
        },
        quem(usuario),
        restrito,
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
  const usuario = await exigirUsuario((u) => pode.editar(u) || !!estoqueFixo(u))
  try {
    const nome = await vincularCodigo(Number(id), String(codigo ?? '').slice(0, 64), estoqueFixo(usuario))
    revalidatePath('/consumo')
    return { ok: true, nome }
  } catch (erro) {
    return { ok: false, erro: mensagem(erro, 'Falha ao vincular o código.') }
  }
}
