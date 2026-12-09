import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Cabecalho, Painel, Selo, Vazio } from '@/components/ui'
import { ImportarSap } from '@/components/importar-sap'
import { exigirUsuario, pode } from '@/lib/auth'
import { dataHora, moeda, numero } from '@/lib/formato'
import { conferenciaSap, type ItemConferencia } from '@/lib/sap'

export const metadata = { title: 'Conferência com o SAP' }

function Tabela({ itens, diferenca = false }: { itens: ItemConferencia[]; diferenca?: boolean }) {
  const comValor = itens.some((i) => i.valor_grupo != null)
  return (
    <div className="overflow-x-auto">
      <table className="tabela">
        <thead>
          <tr>
            <th>Código</th>
            <th>Material</th>
            <th className="text-right">Contado</th>
            <th className="text-right">SAP</th>
            {diferenca && <th className="text-right">Diferença</th>}
            {comValor && <th className="text-right">{diferenca ? 'Valor da diferença' : 'Valor no SAP'}</th>}
          </tr>
        </thead>
        <tbody>
          {itens.map((i) => {
            const dif = i.contado != null && i.sap != null ? Number(i.contado) - Number(i.sap) : null
            return (
              <tr key={i.codigo}>
                <td className="codigo text-xs whitespace-nowrap">{i.codigo}</td>
                <td>
                  {i.material_id ? (
                    <Link className="text-ink hover:underline" href={`/materiais/${i.material_id}`}>
                      {i.nome || `Material ${i.material_id}`}
                    </Link>
                  ) : (
                    <span className="text-ink-2">{i.nome || '—'}</span>
                  )}
                  {i.cadastros > 1 && <span className="ml-2 text-xs text-warn-ink">{i.cadastros} cadastros com este código</span>}
                  {!i.material_id && <span className="ml-2 text-xs text-muted">fora do catálogo</span>}
                </td>
                <td className="text-right">{i.contado == null ? '—' : numero(i.contado)}</td>
                <td className="text-right">
                  {i.sap == null ? '—' : numero(i.sap)} <span className="text-xs text-muted">{i.unidade ?? ''}</span>
                </td>
                {diferenca && (
                  <td className={`text-right font-semibold ${dif != null && dif > 0 ? 'text-warn-ink' : 'text-crit-ink'}`}>
                    {dif == null ? '—' : `${dif > 0 ? 'sobra ' : 'falta '}${numero(Math.abs(dif))}`}
                  </td>
                )}
                {comValor && <td className="text-right whitespace-nowrap">{i.valor_grupo == null ? '—' : moeda(i.valor_grupo)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default async function PaginaConferenciaSap() {
  const usuario = await exigirUsuario(pode.verGestao)
  const { grupos, valores, contadosSemCodigo, ultima } = await conferenciaSap()
  const reais = (v: number | null) => (v == null ? '' : ` · ${moeda(v)}`)

  return (
    <>
      <Link href="/materiais" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Materiais
      </Link>
      <Cabecalho
        sobre="Inventário"
        titulo="Conferência com o SAP"
        descricao={
          ultima
            ? `Saldo do SAP de ${dataHora(ultima.em)}${ultima.arquivo ? ` (${ultima.arquivo})` : ''}, ${numero(ultima.codigos)} códigos${ultima.valor != null && ultima.com_preco ? `, valor total ${moeda(Number(ultima.valor))}${ultima.com_preco < ultima.codigos ? ` (${numero(ultima.com_preco)} com preço)` : ''}` : ' (sem preço médio: suba a ZMR37 ou MB52 com preço/valor para ver em R$)'}. Contado = soma da contagem dos cadastros com o código.`
            : 'Ainda não há relatório do SAP no app. Suba o relatório de estoque para comparar com a contagem.'
        }
      />

      <div className="space-y-4">
        {pode.editar(usuario) && (
          <Painel
            titulo="Subir relatório do SAP"
            descricao="Exporte o estoque do depósito (MB52, ZMR37 ou planilha com código, nome e quantidade) e suba aqui."
          >
            <ImportarSap />
          </Painel>
        )}

        <div className="flex flex-wrap gap-2 text-sm">
          <Selo tom="critico">
            {numero(grupos.diverge.length)} com diferença{reais(valores.diverge)}
          </Selo>
          <Selo tom="alerta">
            {numero(grupos.semContagem.length)} no SAP sem contagem{reais(valores.semContagem)}
          </Selo>
          <Selo tom="info">{numero(grupos.foraDoRelatorio.length)} contados fora do relatório</Selo>
          <Selo tom="bom">
            {numero(grupos.bate.length)} batem{reais(valores.bate)}
          </Selo>
          <Link href="/materiais?falta=codigo" className="underline-offset-2 hover:underline">
            <Selo tom="neutro">{numero(contadosSemCodigo)} contados sem código</Selo>
          </Link>
        </div>

        {!ultima && !grupos.foraDoRelatorio.length ? (
          <Vazio texto="Sem relatório do SAP ainda." />
        ) : (
          <>
            {grupos.diverge.length > 0 && (
              <Painel
                titulo="Contagem diferente do SAP"
                descricao="Sobra = tem mais do que o SAP diz; falta = tem menos. Recontar antes de pedir ajuste."
                corpo="tabela"
              >
                <Tabela itens={grupos.diverge} diferenca />
              </Painel>
            )}
            {grupos.semContagem.length > 0 && (
              <Painel
                titulo="No SAP e ninguém contou"
                descricao="Procurar no estoque. Muitos podem estar dentro das caixas sortidas: ao separar, conte e cadastre com o código."
                corpo="tabela"
              >
                <Tabela itens={grupos.semContagem} />
              </Painel>
            )}
            {grupos.foraDoRelatorio.length > 0 && (
              <Painel
                titulo="Contado, mas o código não veio no relatório"
                descricao="O relatório pode ser parcial (outro depósito) ou o código está errado."
                corpo="tabela"
              >
                <Tabela itens={grupos.foraDoRelatorio} />
              </Painel>
            )}
            {grupos.bate.length > 0 && (
              <Painel titulo="Contagem igual ao SAP" corpo="tabela">
                <Tabela itens={grupos.bate} />
              </Painel>
            )}
          </>
        )}
      </div>
    </>
  )
}
