import { FileSpreadsheet } from 'lucide-react'
import { AbasEstoque } from '@/components/abas-estoque'
import { Cabecalho } from '@/components/ui'
import { Consumo } from '@/components/consumo'
import { estoqueFixo, exigirUsuario, pode } from '@/lib/auth'
import { gerenciasUsadas, listarConsumo, movimentosConsumo } from '@/lib/consumo'
import { DESCRICAO_ESTOQUE, estoqueDe } from '@/lib/estoques'

export const metadata = { title: 'Consumo' }

export default async function PaginaConsumo({ searchParams }: { searchParams: Promise<{ estoque?: string }> }) {
  const usuario = await exigirUsuario()
  const fixo = estoqueFixo(usuario)
  const estoque = fixo ?? estoqueDe((await searchParams).estoque)
  const [produtos, movimentos, gerencias] = await Promise.all([listarConsumo(estoque), movimentosConsumo(estoque, 10), gerenciasUsadas()])

  return (
    <>
      <Cabecalho
        titulo="Consumo"
        sobre={DESCRICAO_ESTOQUE[estoque]}
        acoes={
          pode.verGestao(usuario) || fixo ? (
            <a href={`/api/exportar-materiais?tipo=consumo&estoque=${estoque}`} className="btn">
              <FileSpreadsheet className="size-4" aria-hidden /> Excel
            </a>
          ) : undefined
        }
        descricao="Bipe os itens (leitor ou câmera), acerte a quantidade, informe quem está retirando ou trazendo (matrícula, nome e gerência) e confirme. Tudo fica no histórico e pode ser desfeito. Repor e corrigir é só do abastecimento."
      />
      {!fixo && <AbasEstoque caminho="/consumo" atual={estoque} />}
      <Consumo
        key={estoque}
        estoque={estoque}
        produtos={produtos.map((p) => ({
          ...p,
          saldo: Number(p.saldo),
          estoque_minimo: p.estoque_minimo == null ? null : Number(p.estoque_minimo),
        }))}
        movimentos={movimentos.map((m) => ({
          ...m,
          delta: Number(m.delta),
          saldo: Number(m.saldo),
          em: new Date(m.em).toISOString(),
        }))}
        podeEditar={pode.gerirConsumo(usuario, estoque)}
        eu={usuario.matricula ? `${usuario.nome} (${usuario.matricula})` : usuario.nome}
        meusDados={{ nome: usuario.nome, matricula: usuario.matricula ?? null }}
        gerencias={gerencias}
      />
    </>
  )
}
