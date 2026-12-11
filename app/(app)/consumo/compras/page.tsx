import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { AbasEstoque } from '@/components/abas-estoque'
import { Cabecalho, Vazio } from '@/components/ui'
import { BotaoImprimir } from '@/components/consumo'
import { estoqueFixo, exigirUsuario } from '@/lib/auth'
import { listaCompras } from '@/lib/consumo'
import { comEstoque, DESCRICAO_ESTOQUE, estoqueDe } from '@/lib/estoques'
import { dataHora, numero } from '@/lib/formato'

export const metadata = { title: 'Lista de compras' }

export default async function PaginaCompras({ searchParams }: { searchParams: Promise<{ estoque?: string }> }) {
  const usuario = await exigirUsuario()
  const fixo = estoqueFixo(usuario)
  const estoque = fixo ?? estoqueDe((await searchParams).estoque)
  const itens = await listaCompras(estoque)

  return (
    <>
      <Link href={comEstoque('/consumo', estoque)} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink print:hidden">
        <ArrowLeft className="size-4" aria-hidden /> Consumo
      </Link>
      {!fixo && <AbasEstoque caminho="/consumo/compras" atual={estoque} />}
      <div className="imprimir">
        <Cabecalho
          sobre={DESCRICAO_ESTOQUE[estoque]}
          titulo="Lista de compras"
          descricao={`Produtos no mínimo ou abaixo, em ${dataHora(new Date())}. A sugestão completa até o máximo do produto (sem máximo, até o dobro do mínimo).`}
          acoes={itens.length ? <BotaoImprimir /> : undefined}
        />
        {itens.length ? (
          <div className="card overflow-x-auto">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Código</th>
                  <th className="text-right">Tem</th>
                  <th className="text-right">Mínimo</th>
                  <th className="text-right">Comprar</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.id}>
                    <td className="font-medium text-ink">{i.nome}</td>
                    <td className="codigo text-xs text-muted">{[i.codigo_sap && `SAP ${i.codigo_sap}`, i.codigo_barras].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="text-right text-crit-ink">{numero(i.saldo)}</td>
                    <td className="text-right">{numero(i.estoque_minimo)}</td>
                    <td className="text-right font-semibold text-ink">
                      {numero(i.comprar)} {i.unidade}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Vazio texto="Nada para comprar: nenhum produto está no mínimo." />
        )}
      </div>
    </>
  )
}
