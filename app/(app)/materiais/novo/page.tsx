import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Cabecalho, Painel } from '@/components/ui'
import { FormMaterial } from '@/components/identificacao'
import { exigirUsuario, pode } from '@/lib/auth'
import { AREAS_MATERIAL } from '@/lib/materiais'

export const metadata = { title: 'Novo material' }

export default async function PaginaNovoMaterial() {
  const usuario = await exigirUsuario(pode.verTudo)
  const editor = pode.editar(usuario)

  return (
    <>
      <Link href="/materiais" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Materiais
      </Link>
      <Cabecalho
        titulo="Novo material"
        descricao="Chegou material que não está no catálogo? Tire a foto e preencha o que souber. Se ninguém souber o que é, ele entra na fila de identificação e a equipe responde."
      />
      <Painel titulo="Dados do material" descricao="Se o código SAP já estiver cadastrado, o app avisa e leva até o material existente, em vez de duplicar.">
        <FormMaterial areas={AREAS_MATERIAL} podeConfirmar={editor} comFoto />
      </Painel>
    </>
  )
}
