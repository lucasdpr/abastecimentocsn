import Link from 'next/link'
import { ClipboardCheck, FileSpreadsheet, ImageOff, LayoutGrid, List, ListChecks, MapPin, Plus, Scale } from 'lucide-react'
import { Busca, Cabecalho, Paginacao, Selo, Vazio } from '@/components/ui'
import { BaixarFotos } from '@/components/baixar-fotos'
import { SeletorFiltro } from '@/components/seletor-filtro'
import { exigirUsuario, pode } from '@/lib/auth'
import { numero } from '@/lib/formato'
import { AREAS_MATERIAL, fotosPendentes, listarMateriais, STATUS_MATERIAL, type LinhaMaterial, type OrdemMateriais, type StatusMaterial } from '@/lib/materiais'

export const metadata = { title: 'Materiais' }

type Params = { busca?: string; status?: string; area?: string; falta?: string; ordem?: string; vista?: string; pagina?: string }

const TOM_STATUS: Record<StatusMaterial, 'critico' | 'alerta' | 'bom'> = { pendente: 'critico', respondido: 'alerta', confirmado: 'bom' }
const ORDENS: Array<{ valor: string; rotulo: string }> = [
  { valor: '', rotulo: 'Nome (A–Z)' },
  { valor: 'local', rotulo: 'Prateleira' },
  { valor: 'fila', rotulo: 'A identificar primeiro' },
]

function link(base: Record<string, string | undefined>, muda: Record<string, string | undefined>) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...base, ...muda })) if (v && k !== 'pagina') p.set(k, v)
  return `/materiais${p.size ? `?${p}` : ''}`
}

function Foto({ m, className }: { m: LinhaMaterial; className: string }) {
  return (
    <div className={`grid shrink-0 place-items-center overflow-hidden bg-surface-3 ${className}`}>
      {m.foto_id ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/materiais/foto/${m.foto_id}`} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <ImageOff className="size-4 text-muted" aria-hidden />
      )}
    </div>
  )
}

const nomeDe = (m: LinhaMaterial) => m.nome || (m.nao_sei ? 'Ninguém soube identificar' : 'Sem nome ainda')
const qtd = (v: string | null, unidade: string | null) => (v == null ? '—' : `${numero(v)}${unidade ? ` ${unidade}` : ''}`)

/** Saldo do SAP com a diferença para o contado, quando os dois existem. */
function Sap({ m }: { m: LinhaMaterial }) {
  if (m.saldo_sap == null) return <span className="text-muted">—</span>
  const dif = m.quantidade_contada == null ? null : Number(m.quantidade_contada) - Number(m.saldo_sap)
  return (
    <span className="whitespace-nowrap">
      {numero(m.saldo_sap)}
      {dif != null && dif !== 0 && (
        <span className={`ml-1 text-xs font-semibold ${dif > 0 ? 'text-warn-ink' : 'text-crit-ink'}`}>
          ({dif > 0 ? '+' : ''}
          {numero(dif)})
        </span>
      )}
    </span>
  )
}

function Avisos({ m }: { m: LinhaMaterial }) {
  return (
    <>
      <Selo tom={TOM_STATUS[m.status]} icone={false}>
        {STATUS_MATERIAL[m.status]}
      </Selo>
      {m.divergente && <Selo tom="alerta">Divergente</Selo>}
      {m.codigo_repetido && <Selo tom="alerta">Código repetido</Selo>}
    </>
  )
}

const COLUNAS = 'md:grid-cols-[48px_minmax(0,1fr)_100px_110px_80px_200px]'

export default async function PaginaMateriais({ searchParams }: { searchParams: Promise<Params> }) {
  const usuario = await exigirUsuario(pode.verTudo)
  const sp = await searchParams
  const pagina = Math.max(1, Number(sp.pagina) || 1)
  const admin = pode.administrar(usuario)
  const gestao = pode.verGestao(usuario)
  const fotos = sp.vista === 'fotos'
  const ordem = (['local', 'fila'].includes(sp.ordem ?? '') ? sp.ordem : 'nome') as OrdemMateriais
  const [{ linhas, total, porPagina, contagem, resumo }, semFotoBaixar] = await Promise.all([
    listarMateriais({ busca: sp.busca, status: sp.status, area: sp.area, falta: sp.falta, ordem, pagina, porPagina: fotos ? 24 : 50 }),
    admin ? fotosPendentes() : Promise.resolve(0),
  ])
  const parametros = { busca: sp.busca, status: sp.status, area: sp.area, falta: sp.falta, ordem: sp.ordem, vista: sp.vista }
  const filtrando = Boolean(sp.busca || sp.status || sp.area || sp.falta)

  const atalhos = [
    { rotulo: 'Todos', n: resumo.total, ativo: !sp.status && !sp.falta, href: link(parametros, { status: undefined, falta: undefined }) },
    { rotulo: 'A identificar', n: contagem.pendente ?? 0, ativo: sp.status === 'pendente', href: link(parametros, { status: 'pendente', falta: undefined }) },
    { rotulo: 'Contados sem código', n: resumo.semCodigo, ativo: sp.falta === 'codigo', href: link(parametros, { falta: 'codigo', status: undefined }) },
    { rotulo: 'Sem foto', n: resumo.semFoto, ativo: sp.falta === 'foto', href: link(parametros, { falta: 'foto', status: undefined }) },
  ]

  return (
    <>
      <Cabecalho
        titulo="Materiais"
        descricao="Tudo o que tem no almoxarifado: quanto foi contado, em que prateleira está e o saldo no SAP."
        acoes={
          <>
            <Link href="/materiais/fila" className="btn">
              <ListChecks className="size-4" aria-hidden /> Identificar
            </Link>
            <Link href="/materiais/novo" className="btn btn-primary">
              <Plus className="size-4" aria-hidden /> Novo material
            </Link>
          </>
        }
      />

      {gestao && (
        <nav aria-label="Ferramentas" className="-mt-3 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Link href="/materiais/sap" className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink">
            <Scale className="size-4" aria-hidden /> Conferir com SAP
          </Link>
          <Link href="/materiais/autodeclaracao" className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink">
            <ClipboardCheck className="size-4" aria-hidden /> Auto declaração
          </Link>
          <Link href="/materiais/levantamento" className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink">
            <MapPin className="size-4" aria-hidden /> Levantamento (código e prateleira)
          </Link>
          <a href="/api/exportar-materiais?tipo=catalogo" className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink">
            <FileSpreadsheet className="size-4" aria-hidden /> Baixar Excel
          </a>
          {admin && semFotoBaixar > 0 && <BaixarFotos pendentes={semFotoBaixar} />}
        </nav>
      )}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {atalhos.map((a) => (
          <Link
            key={a.rotulo}
            href={a.href}
            aria-current={a.ativo ? 'page' : undefined}
            className={`rounded-xl border px-3 py-2.5 transition-colors ${a.ativo ? 'border-ink bg-ink text-surface' : 'border-line bg-surface hover:border-line-strong'}`}
          >
            <span className={`block text-xs ${a.ativo ? 'text-surface/80' : 'text-muted'}`}>{a.rotulo}</span>
            <span className="num text-lg font-semibold">{numero(a.n)}</span>
          </Link>
        ))}
      </div>

      <div className="mb-3 space-y-2">
        <Busca placeholder="Nome, código SAP, onde usa ou prateleira (ex.: A8)…" valor={sp.busca} ocultos={{ ...parametros, busca: undefined }} />
        <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap sm:gap-x-4">
          <SeletorFiltro
            base="/materiais"
            parametros={parametros}
            chave="area"
            rotulo="Área"
            opcoes={[{ valor: '', rotulo: 'Todas' }, ...Object.entries(AREAS_MATERIAL).map(([valor, rotulo]) => ({ valor, rotulo }))]}
          />
          <SeletorFiltro
            base="/materiais"
            parametros={parametros}
            chave="status"
            rotulo="Situação"
            opcoes={[
              { valor: '', rotulo: 'Todas' },
              ...(Object.keys(STATUS_MATERIAL) as StatusMaterial[]).map((s) => ({ valor: s, rotulo: STATUS_MATERIAL[s] })),
            ]}
          />
          <SeletorFiltro base="/materiais" parametros={parametros} chave="ordem" rotulo="Ordenar" opcoes={ORDENS} />
          <div className="flex justify-self-end rounded-lg border border-line p-0.5 sm:ml-auto" role="group" aria-label="Modo de exibição">
            <Link
              href={link(parametros, { vista: undefined })}
              aria-current={!fotos ? 'page' : undefined}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${!fotos ? 'bg-ink text-surface' : 'text-ink-2'}`}
            >
              <List className="size-3.5" aria-hidden /> Lista
            </Link>
            <Link
              href={link(parametros, { vista: 'fotos' })}
              aria-current={fotos ? 'page' : undefined}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${fotos ? 'bg-ink text-surface' : 'text-ink-2'}`}
            >
              <LayoutGrid className="size-3.5" aria-hidden /> Fotos
            </Link>
          </div>
        </div>
      </div>

      <p className="mb-2 text-xs text-muted">
        {numero(total)} {total === 1 ? 'material' : 'materiais'}
        {filtrando && (
          <>
            {' · '}
            <Link href={link({ ordem: sp.ordem, vista: sp.vista }, {})} className="underline-offset-2 hover:underline">
              limpar filtros
            </Link>
          </>
        )}
      </p>

      {!linhas.length ? (
        <Vazio texto={resumo.total ? 'Nenhum material neste filtro.' : 'O catálogo ainda está vazio.'} />
      ) : fotos ? (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {linhas.map((m) => (
            <li key={m.id}>
              <Link href={`/materiais/${m.id}`} className="card block overflow-hidden transition-colors hover:border-line-strong">
                <Foto m={m} className="aspect-[4/3] w-full" />
                <div className="space-y-1.5 p-3">
                  <p className="truncate text-sm font-medium text-ink">{nomeDe(m)}</p>
                  <p className="codigo truncate text-xs text-muted">
                    {m.codigo_sap ? `SAP ${m.codigo_sap}` : 'Sem código SAP'}
                    {m.localizacao ? ` · ${m.localizacao}` : ''}
                  </p>
                  <p className="text-xs text-ink-2">Contado: {qtd(m.quantidade_contada, m.unidade)}</p>
                  <div className="flex flex-wrap gap-1">
                    <Avisos m={m} />
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card overflow-hidden">
          <div className={`hidden gap-3 border-b border-line bg-surface-2 px-3 py-2 text-xs font-medium text-muted md:grid ${COLUNAS}`}>
            <span />
            <span>Material</span>
            <span className="text-right">Contado</span>
            <span className="text-right">SAP</span>
            <span>Prateleira</span>
            <span>Situação</span>
          </div>
          <ul className="divide-y divide-line">
            {linhas.map((m) => (
              <li key={m.id}>
                <Link
                  href={`/materiais/${m.id}`}
                  className={`grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2 ${COLUNAS}`}
                >
                  <Foto m={m} className="size-11 rounded-lg md:size-12" />
                  <div className="min-w-0">
                    <p className={`truncate text-sm font-medium ${m.nome ? 'text-ink' : 'text-muted italic'}`}>{nomeDe(m)}</p>
                    <p className="truncate text-xs text-muted">
                      <span className="codigo">{m.codigo_sap ?? 'sem código'}</span>
                      {m.onde_usa ? ` · ${m.onde_usa}` : ''}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1 md:hidden">
                      {m.localizacao && <span className="codigo rounded-md bg-surface-3 px-1.5 py-0.5 text-xs text-ink-2">{m.localizacao}</span>}
                      {m.status !== 'confirmado' && <Avisos m={m} />}
                    </div>
                  </div>
                  <div className="text-right text-sm font-semibold whitespace-nowrap text-ink">
                    {qtd(m.quantidade_contada, m.unidade)}
                    {m.saldo_sap != null && (
                      <p className="text-xs font-normal text-muted md:hidden">
                        SAP <Sap m={m} />
                      </p>
                    )}
                  </div>
                  <div className="hidden text-right text-sm md:block">
                    <Sap m={m} />
                  </div>
                  <div className="codigo hidden text-sm text-ink-2 md:block">{m.localizacao ?? <span className="text-muted">—</span>}</div>
                  <div className="hidden flex-wrap gap-1 md:flex">
                    <Avisos m={m} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Paginacao base="/materiais" parametros={parametros} pagina={pagina} total={total} porPagina={porPagina} />
    </>
  )
}
