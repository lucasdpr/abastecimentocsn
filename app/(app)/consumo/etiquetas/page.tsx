import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Cabecalho, Vazio } from '@/components/ui'
import { Etiquetas } from '@/components/etiquetas'
import { exigirUsuario, pode } from '@/lib/auth'
import { listarConsumo } from '@/lib/consumo'

export const metadata = { title: 'Etiquetas' }

export default async function PaginaEtiquetas() {
  await exigirUsuario(pode.editar)
  const produtos = await listarConsumo()
  // O código da etiqueta é o que o leitor vai bipar: o código de barras cadastrado ou, sem ele, o código SAP.
  const itens = produtos
    .map((p) => ({ id: p.id, nome: p.nome ?? 'Sem nome', codigo: (p.codigo_barras ?? p.codigo_sap ?? '').trim() }))
    .filter((i) => /^[\x20-\x7E]+$/.test(i.codigo))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  const semCodigo = produtos.length - itens.length

  return (
    <>
      <Link href="/consumo" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> Consumo
      </Link>
      <div className="print:hidden">
        <Cabecalho
          sobre="Limpeza e escritório"
          titulo="Etiquetas"
          descricao={`Nome em cima, código de barras (Code 128) e o número embaixo. Cole na prateleira ou na caixa do produto: bipar a etiqueta acha o produto.${semCodigo ? ` ${semCodigo} produto(s) sem código ficaram de fora.` : ''}`}
        />
      </div>
      {itens.length ? <Etiquetas itens={itens} /> : <Vazio texto="Nenhum produto com código para etiquetar." />}
    </>
  )
}
