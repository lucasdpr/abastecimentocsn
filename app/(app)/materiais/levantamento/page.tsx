import Link from 'next/link'
import { ArrowLeft, Download } from 'lucide-react'
import { Cabecalho, Painel } from '@/components/ui'
import { SubirLevantamento } from '@/components/levantamento'
import { exigirUsuario, pode } from '@/lib/auth'
import { queryOne } from '@/lib/db'
import { numero } from '@/lib/formato'
import { garantirMateriais } from '@/lib/materiais'

export const metadata = { title: 'Levantamento' }

export default async function PaginaLevantamento() {
  const usuario = await exigirUsuario(pode.verGestao)
  await garantirMateriais()
  const r = await queryOne<{ sem_codigo: number; sem_prateleira: number; faltam: number; total: number }>(
    `select count(*)::int as total, count(*) filter (where codigo_sap is null)::int as sem_codigo,
            count(*) filter (where localizacao is null)::int as sem_prateleira,
            count(*) filter (where codigo_sap is null or localizacao is null)::int as faltam
       from materiais where ativo and area not in ('quartinho', 'jato')`,
  )

  return (
    <>
      <Link href="/materiais" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Materiais
      </Link>
      <Cabecalho
        sobre="Inventário"
        titulo="Levantamento de código e prateleira"
        descricao={`Dos ${numero(r?.total ?? 0)} materiais, ${numero(r?.sem_codigo ?? 0)} estão sem código SAP e ${numero(r?.sem_prateleira ?? 0)} sem prateleira. Baixe a planilha, preencha e suba de volta: o app grava tudo de uma vez.`}
      />
      <div className="space-y-4">
        <Painel titulo="1. Baixar a planilha" descricao="Leve no celular ou impressa nas prateleiras, ou mande para quem acha os códigos no SAP.">
          <div className="flex flex-wrap gap-2">
            <a href="/api/levantamento" className="btn btn-primary">
              <Download className="size-4" aria-hidden /> Só o que falta ({numero(r?.faltam ?? 0)})
            </a>
            <a href="/api/levantamento?todos=1" className="btn">
              <Download className="size-4" aria-hidden /> Todos os materiais ({numero(r?.total ?? 0)})
            </a>
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-2">
            <li>
              Preencha só as colunas amarelas: <b>Contado</b>, <b>Código SAP</b> e <b>Prateleira</b> (ex.: A8). Pode deixar em branco o que não souber.
            </li>
            <li>Não mude a coluna ID: é ela que liga a linha ao material.</li>
            <li>Material sem nome: o link &quot;Ver foto&quot; abre o cadastro no app.</li>
          </ul>
        </Painel>
        {pode.editar(usuario) && (
          <Painel titulo="2. Subir a planilha preenchida" descricao="Antes de gravar, o app mostra cada mudança. Célula vazia não apaga nada.">
            <SubirLevantamento />
          </Painel>
        )}
      </div>
    </>
  )
}
