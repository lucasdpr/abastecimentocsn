'use server'

import { revalidatePath } from 'next/cache'
import { exigirUsuario, pode } from '@/lib/auth'
import { preencherVazios, salvarCampo, type CampoAutodeclaracao } from '@/lib/autodeclaracao'

export async function salvarCampoAuto(id: number, campo: CampoAutodeclaracao, valor: string | null): Promise<{ ok?: boolean; erro?: string }> {
  await exigirUsuario(pode.editar)
  try {
    await salvarCampo(Number(id), campo, valor)
    return { ok: true }
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Falha ao salvar.' }
  }
}

export type EstadoPreencher = { ok?: boolean; erro?: string; n?: number } | null

export async function preencherVaziosAuto(_anterior: EstadoPreencher, form: FormData): Promise<EstadoPreencher> {
  await exigirUsuario(pode.editar)
  try {
    const n = await preencherVazios(String(form.get('campo')) as CampoAutodeclaracao, String(form.get('valor') ?? ''))
    revalidatePath('/materiais/autodeclaracao')
    return { ok: true, n }
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Falha ao preencher.' }
  }
}
