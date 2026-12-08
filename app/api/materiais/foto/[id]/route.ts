import { NextResponse } from 'next/server'
import { usuarioAtual } from '@/lib/auth'
import { fotoMaterial } from '@/lib/materiais'

/** Foto de um material. O id da foto muda quando a foto é trocada, então o navegador pode guardar em cache. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await usuarioAtual())) return NextResponse.json({ erro: 'Não autorizado.' }, { status: 401 })
  const { id } = await params
  const numero = Number(id)
  if (!Number.isInteger(numero) || numero <= 0) return NextResponse.json({ erro: 'Foto inválida.' }, { status: 400 })
  const foto = await fotoMaterial(numero)
  if (!foto) return NextResponse.json({ erro: 'Foto não encontrada.' }, { status: 404 })
  return new Response(new Uint8Array(foto.dados), {
    headers: { 'content-type': foto.tipo, 'cache-control': 'private, max-age=31536000, immutable' },
  })
}
