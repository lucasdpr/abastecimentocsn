import Link from 'next/link'
import { ArrowLeft, FileSpreadsheet } from 'lucide-react'
import { Cabecalho, Filtros, Painel, Selo, Vazio } from '@/components/ui'
import { LinhaAuto, PreencherVazios } from '@/components/autodeclaracao'
import { exigirUsuario, pode } from '@/lib/auth'
import { GG, listarAutodeclaracao } from '@/lib/autodeclaracao'
import { moeda, numero } from '@/lib/formato'

export const metadata = { title: 'Auto declaração' }

export default async function PaginaAutodeclaracao({ searchParams }: { searchParams: Promise<{ pendentes?: string }> }) {
  const usuario = await exigirUsuario(pode.verGestao)
  const { pendentes } = await searchParams
  const todas = await listarAutodeclaracao()
  const linhas = pendentes === '1' ? await listarAutodeclaracao({ pendentes: true }) : todas
  const prontas = todas.filter((m) => m.tipo_material && m.definicao && (m.definicao !== 'devolver' || m.motivo_devolucao)).length
  const comValor = todas.filter((m) => m.valor_unitario != null)
  const total = comValor.reduce((t, m) => t + Number(m.valor_unitario) * Number(m.quantidade ?? 0), 0)
  const editor = pode.editar(usuario)

  return (
    <>
      <Link href="/materiais" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Materiais
      </Link>
      <Cabecalho
        sobre={`Modelo Base ${GG}`}
        titulo="Auto declaração"
        descricao="Todos os materiais contados que estão com a gerência (oficina e inventário). Para cada um: consumo ou sobressalente, aplicar (data e ordem) ou devolver (motivo). Cada campo salva sozinho. A planilha sai no mesmo modelo, com GG = GGMA."
        acoes={
          <a href="/api/autodeclaracao" className="btn btn-primary">
            <FileSpreadsheet className="size-4" aria-hidden /> Baixar no modelo (Excel)
          </a>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Selo tom="bom">
          {numero(prontas)} de {numero(todas.length)} preenchidos
        </Selo>
        <Selo tom={comValor.length < todas.length ? 'alerta' : 'info'}>
          {comValor.length ? `${moeda(total)} em ${numero(comValor.length)} com preço do SAP` : 'Sem preço do SAP ainda (importar a ZMR37)'}
        </Selo>
      </div>
      <div className="space-y-4">
        {editor && (
          <Painel titulo="Preencher de uma vez">
            <PreencherVazios />
          </Painel>
        )}
        <Filtros
          base="/materiais/autodeclaracao"
          parametros={{ pendentes }}
          chave="pendentes"
          opcoes={[
            { valor: '', rotulo: 'Todos' },
            { valor: '1', rotulo: 'Falta preencher' },
          ]}
        />
        {!linhas.length ? (
          <Vazio texto={todas.length ? 'Tudo preenchido.' : 'Nenhum material contado ainda.'} />
        ) : (
          <section className="card overflow-x-auto">
            <datalist id="eventos">
              <option value="Revisão Dezembro" />
              <option value="Parada programada" />
              <option value="Manutenção corretiva" />
              <option value="Manutenção preventiva" />
              <option value="GMLC" />
            </datalist>
            <table className="tabela">
              <thead>
                <tr>
                  <th>G</th>
                  <th>Tipo de material</th>
                  <th>Cód.</th>
                  <th>Descrição</th>
                  <th className="text-right">Qtd.</th>
                  <th>Definição</th>
                  <th>Data de aplicação</th>
                  <th>Ordem de manutenção</th>
                  <th>Tipo de evento</th>
                  <th>Motivo devolução</th>
                  <th className="text-right">Valor unitário</th>
                  <th className="text-right">Valor total</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((m) => (
                  <LinhaAuto key={m.id} m={m} podeEditar={editor} />
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  )
}
