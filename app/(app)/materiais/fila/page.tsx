import Link from 'next/link'
import { ArrowLeft, ImageOff, SkipForward } from 'lucide-react'
import { Cabecalho, Vazio } from '@/components/ui'
import { RespostaDaFila } from '@/components/identificacao'
import { exigirUsuario, pode } from '@/lib/auth'
import { proximoDaFila } from '@/lib/identificacao'
import { numero } from '@/lib/formato'

export const metadata = { title: 'Identificar materiais' }

export default async function PaginaFila({ searchParams }: { searchParams: Promise<{ depois?: string }> }) {
  const usuario = await exigirUsuario(pode.verTudo)
  const { depois } = await searchParams
  const quem = usuario.matricula ? `${usuario.nome} (${usuario.matricula})` : usuario.nome
  const { item, faltam } = await proximoDaFila(quem, Math.max(0, Number(depois) || 0))

  return (
    <>
      <Link href="/materiais" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Materiais
      </Link>
      <Cabecalho
        sobre="Fila de identificação"
        titulo="O que é isto?"
        descricao={
          faltam
            ? `${numero(faltam)} ${faltam === 1 ? 'material espera' : 'materiais esperam'} a sua resposta. Se conhece, diga o nome, o código SAP e onde usa. Se não, toque em "Não sei" ou pule.`
            : undefined
        }
      />
      {!item ? (
        <Vazio
          texto="Pronto! Não falta nenhum material para você identificar. Obrigado."
          acao={
            <Link href="/materiais" className="btn">
              Ver o catálogo
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="space-y-3">
            {item.fotos.length ? (
              item.fotos.map((f) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={f} src={`/api/materiais/foto/${f}`} alt="Foto do material" className="w-full rounded-2xl border border-line" />
              ))
            ) : (
              <div className="grid aspect-[4/3] place-items-center rounded-2xl bg-surface-3">
                <ImageOff className="size-8 text-muted" aria-hidden />
              </div>
            )}
            {(item.nome || item.onde_usa || item.observacao) && (
              <p className="text-sm text-ink-2">
                {[item.nome && `Pista: ${item.nome}`, item.onde_usa && `usa em ${item.onde_usa}`, item.observacao].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <div className="card space-y-4 p-4 md:p-5">
            <div className="flex items-center justify-between gap-2 text-xs text-muted">
              <span>{item.lote ? `${item.lote}${item.numero_no_lote ? ` · foto ${item.numero_no_lote}` : ''}` : `Material ${item.id}`}</span>
              <Link href={`/materiais/fila?depois=${item.id}`} className="btn btn-ghost btn-sm">
                Pular <SkipForward className="size-3.5" aria-hidden />
              </Link>
            </div>
            <RespostaDaFila materialId={item.id} />
            <Link href={`/materiais/${item.id}`} className="block text-xs text-muted underline">
              Ver a página do material (respostas dos outros)
            </Link>
          </div>
        </div>
      )}
    </>
  )
}
