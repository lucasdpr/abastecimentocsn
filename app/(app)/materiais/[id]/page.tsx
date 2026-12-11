import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Cabecalho, Painel, Selo } from '@/components/ui'
import { BotaoEscolher, FormFoto, FormMaterial, FormResposta } from '@/components/identificacao'
import { exigirUsuario, pode } from '@/lib/auth'
import { dataHora, numero } from '@/lib/formato'
import { AREAS_MATERIAL, detalheMaterial, STATUS_MATERIAL, type StatusMaterial } from '@/lib/materiais'

export const metadata = { title: 'Material' }

const TOM_STATUS: Record<StatusMaterial, 'critico' | 'alerta' | 'bom'> = { pendente: 'critico', respondido: 'alerta', confirmado: 'bom' }

function Campo({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{rotulo}</dt>
      <dd className="mt-0.5 text-sm text-ink">{valor || <span className="text-muted">—</span>}</dd>
    </div>
  )
}

export default async function PaginaMaterial({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await exigirUsuario(pode.verTudo)
  const editor = pode.editar(usuario)
  const { id } = await params
  const idNumero = Number(id)
  if (!Number.isInteger(idNumero) || idNumero <= 0) notFound()
  const dados = await detalheMaterial(idNumero)
  if (!dados) notFound()
  const { material: m, fotos, identificacoes, mesmoCodigo } = dados
  const quantidade = (v: string | null, unidade: string | null) => (v == null ? null : `${numero(v)}${unidade ? ` ${unidade}` : ''}`)

  return (
    <>
      <Link href="/materiais" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Materiais
      </Link>
      <Cabecalho
        titulo={m.nome || (m.nao_sei ? 'Ninguém soube identificar' : 'Material sem nome ainda')}
        descricao={m.codigo_sap ? `Código SAP ${m.codigo_sap}` : 'Ainda sem código SAP'}
        acoes={<Selo tom={TOM_STATUS[m.status]}>{STATUS_MATERIAL[m.status]}</Selo>}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Painel titulo={fotos.length > 1 ? `Fotos (${fotos.length})` : 'Foto'}>
          {fotos.length ? (
            <div className="space-y-3">
              {fotos.map((f) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={f.id} src={`/api/materiais/foto/${f.id}`} alt={m.nome ?? `Material ${m.id}`} className="w-full rounded-lg border border-line" />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">Sem foto.</p>
          )}
          <div className="mt-4">
            <FormFoto materialId={m.id} />
          </div>
        </Painel>

        <div className="space-y-4">
          <Painel titulo="Dados do material">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Campo rotulo="Código SAP" valor={m.codigo_sap && <span className="codigo">{m.codigo_sap}</span>} />
              <Campo rotulo="Área" valor={AREAS_MATERIAL[m.area]} />
              <Campo rotulo="Onde usa" valor={m.onde_usa} />
              <Campo rotulo="Unidade" valor={m.unidade} />
              <Campo rotulo="Quantidade contada" valor={quantidade(m.quantidade_contada, m.unidade)} />
              <Campo
                rotulo="Saldo no SAP"
                valor={
                  m.saldo_sap != null && (
                    <>
                      {quantidade(m.saldo_sap, m.unidade)}
                      {m.quantidade_contada != null && Number(m.quantidade_contada) !== Number(m.saldo_sap) && (
                        <span className="ml-2 text-xs font-semibold text-crit-ink">
                          {Number(m.quantidade_contada) > Number(m.saldo_sap) ? 'sobra' : 'falta'}{' '}
                          {numero(Math.abs(Number(m.quantidade_contada) - Number(m.saldo_sap)))}
                        </span>
                      )}
                      {m.saldo_sap_em && <span className="block text-xs text-muted">em {dataHora(m.saldo_sap_em)}</span>}
                    </>
                  )
                }
              />
              <Campo
                rotulo="Mínimo / máximo"
                valor={m.estoque_minimo != null || m.estoque_maximo != null ? `${m.estoque_minimo ?? '—'} / ${m.estoque_maximo ?? '—'}` : null}
              />
              <Campo rotulo="Localização" valor={m.localizacao} />
              <Campo rotulo="Origem" valor={m.lote ? `${m.lote}${m.numero_no_lote ? ` · foto ${m.numero_no_lote}` : ''}` : null} />
              <Campo rotulo="Cadastrado em" valor={dataHora(m.criado_em)} />
            </dl>
            {m.observacao && <p className="mt-4 rounded-lg bg-surface-3 p-3 text-sm text-ink-2">{m.observacao}</p>}
            {mesmoCodigo.length > 0 && (
              <p className="mt-4 text-sm text-warn-ink">
                Mesmo código em outro cadastro:{' '}
                {mesmoCodigo.map((o, i) => (
                  <span key={o.id}>
                    {i > 0 && ', '}
                    <Link className="underline" href={`/materiais/${o.id}`}>
                      {o.nome || `material ${o.id}`}
                    </Link>
                  </span>
                ))}
              </p>
            )}
          </Painel>

          <Painel
            titulo={`Respostas (${identificacoes.length})`}
            descricao="Cada pessoa que identificou este material. A escolhida vale para o catálogo."
            corpo="tabela"
          >
            {identificacoes.length ? (
              <ul className="divide-y divide-line">
                {identificacoes.map((r) => (
                  <li key={r.id} className="space-y-1 px-4 py-3 text-sm md:px-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">{r.nao_sei ? 'Não sei' : r.nome || '—'}</span>
                      {r.codigo_sap && <span className="codigo text-xs text-muted">SAP {r.codigo_sap}</span>}
                      {r.escolhida && <Selo tom="bom">Escolhida</Selo>}
                      {editor && !r.escolhida && !r.nao_sei && (r.nome || r.codigo_sap) && <BotaoEscolher materialId={m.id} respostaId={r.id} />}
                    </div>
                    <p className="text-xs text-muted">
                      {r.por} · {dataHora(r.em)}
                      {r.onde_usa ? ` · usa em ${r.onde_usa}` : ''}
                      {r.quantidade != null ? ` · ${quantidade(r.quantidade, r.unidade)}` : ''}
                    </p>
                    {r.observacao && <p className="text-xs text-ink-2">{r.observacao}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-sm text-muted md:px-5">Ninguém respondeu ainda.</p>
            )}
          </Painel>

          {m.status === 'confirmado' ? (
            <details className="card p-4 md:p-5">
              <summary className="cursor-pointer text-sm font-medium text-ink">Algo errado? Mandar outra resposta</summary>
              <div className="mt-4">
                <FormResposta materialId={m.id} />
              </div>
            </details>
          ) : (
            <Painel titulo="O que é isto?" descricao={'Se você conhece o material, diga o nome, o código SAP e onde usa. Se não souber, marque "não sei".'}>
              <FormResposta materialId={m.id} />
            </Painel>
          )}

          {editor && (
            <details className="card p-4 md:p-5">
              <summary className="cursor-pointer text-sm font-medium text-ink">Editar material</summary>
              <div className="mt-4">
                <FormMaterial key={m.status} material={m} areas={AREAS_MATERIAL} podeConfirmar />
              </div>
            </details>
          )}
        </div>
      </div>
    </>
  )
}
