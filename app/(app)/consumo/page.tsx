import { FileSpreadsheet } from 'lucide-react'
import { Cabecalho } from '@/components/ui'
import { Consumo } from '@/components/consumo'
import { exigirUsuario, pode } from '@/lib/auth'
import { listarConsumo, movimentosConsumo } from '@/lib/consumo'

export const metadata = { title: 'Consumo' }

export default async function PaginaConsumo() {
  const usuario = await exigirUsuario()
  const [produtos, movimentos] = await Promise.all([listarConsumo(), movimentosConsumo()])
  const eu = usuario.matricula ? `${usuario.nome} (${usuario.matricula})` : usuario.nome

  return (
    <>
      <Cabecalho
        titulo="Consumo"
        sobre="Limpeza e escritório"
        acoes={
          pode.verGestao(usuario) ? (
            <a href="/api/exportar-materiais?tipo=consumo" className="btn">
              <FileSpreadsheet className="size-4" aria-hidden /> Excel
            </a>
          ) : undefined
        }
        descricao="Limpeza, escritório e outros de uso diário. Bipe com o leitor ou pela câmera: em TIRAR a bipada baixa do estoque, em REPOR soma. O abastecimento cadastra, repõe e corrige; os outros só tiram. Toda bipada pode ser desfeita."
      />
      <Consumo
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
        podeEditar={pode.editar(usuario)}
        eu={eu}
      />
    </>
  )
}
