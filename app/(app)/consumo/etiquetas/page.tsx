import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { AbasEstoque } from '@/components/abas-estoque'
import { Cabecalho, Vazio } from '@/components/ui'
import { Etiquetas } from '@/components/etiquetas'
import { redirect } from 'next/navigation'
import { estoqueFixo, exigirUsuario, pode } from '@/lib/auth'
import { listarConsumo } from '@/lib/consumo'
import { comEstoque, DESCRICAO_ESTOQUE, estoqueDe } from '@/lib/estoques'

export const metadata = { title: 'Etiquetas' }

export default async function PaginaEtiquetas({ searchParams }: { searchParams: Promise<{ estoque?: string }> }) {
  const usuario = await exigirUsuario()
  const fixo = estoqueFixo(usuario)
  const estoque = fixo ?? estoqueDe((await searchParams).estoque)
  if (!pode.gerirConsumo(usuario, estoque)) redirect('/consumo')
  const produtos = await listarConsumo(estoque)
  // O código da etiqueta é o que o leitor vai bipar: o código de barras cadastrado ou, sem ele, o código SAP.
  const itens = produtos
    .map((p) => ({ id: p.id, nome: p.nome ?? 'Sem nome', codigo: (p.codigo_barras ?? p.codigo_sap ?? '').trim() }))
    .filter((i) => /^[\x20-\x7E]+$/.test(i.codigo))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  const semCodigo = produtos.length - itens.length

  return (
    <>
      <Link href={comEstoque('/consumo', estoque)} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> Consumo
      </Link>
      <div className="print:hidden">
        <Cabecalho
          sobre={DESCRICAO_ESTOQUE[estoque]}
          titulo="Etiquetas"
          descricao={`Nome em cima, código de barras (Code 128) e o número embaixo. Cole na prateleira ou na caixa do produto: bipar a etiqueta acha o produto.${semCodigo ? ` ${semCodigo} produto(s) sem código ficaram de fora.` : ''}`}
        />
      </div>
      {!fixo && <AbasEstoque caminho="/consumo/etiquetas" atual={estoque} />}
      {itens.length ? <Etiquetas key={estoque} itens={itens} /> : <Vazio texto="Nenhum produto com código para etiquetar." />}
    </>
  )
}
