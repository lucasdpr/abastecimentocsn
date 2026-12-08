'use server'

import { revalidatePath } from 'next/cache'
import { exigirUsuario, pode } from '@/lib/auth'
import { baixarFotosPendentes } from '@/lib/materiais'

export type ResultadoFotos = { ok?: boolean; erro?: string; baixadas?: number; faltam?: number; erros?: string[] } | null

/** Baixa um lote das fotos do Inventário GMLC 360 que ainda não estão no banco. Só administrador. */
export async function baixarFotosInventario(_anterior: ResultadoFotos): Promise<ResultadoFotos> {
  await exigirUsuario(pode.administrar)
  try {
    const r = await baixarFotosPendentes()
    revalidatePath('/materiais')
    return { ok: true, ...r }
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Falha ao baixar as fotos.' }
  }
}
