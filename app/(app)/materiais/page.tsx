import Link from 'next/link'
import { ClipboardCheck, FileSpreadsheet, ImageOff, ListChecks, Plus, Scale } from 'lucide-react'
import { Busca, Cabecalho, Filtros, Paginacao, Selo, Vazio } from '@/components/ui'
import { BaixarFotos } from '@/components/baixar-fotos'
import { exigirUsuario, pode } from '@/lib/auth'
import { numero } from '@/lib/formato'
import { AREAS_MATERIAL, fotosPendentes, listarMateriais, STATUS_MATERIAL, type StatusMaterial } from '@/lib/materiais'

export const metadata = { title: 'Materiais' }

type Params = { busca?: string; status?: string; area?: string; falta?: string; pagina?: string }

const TOM_STATUS: Record<StatusMaterial, 'critico' | 'alerta' | 'bom'> = { pendente: 'critico', respondido: 'alerta', confirmado: 'bom' }

export default async function PaginaMateriais({ searchParams }: { searchParams: Promise<Params> }) {
  const usuario = await exigirUsuario()
  const sp = await searchParams
  const pagina = Math.max(1, Number(sp.pagina) || 1)
  const admin = pode.administrar(usuario)
  const [{ linhas, total, porPagina, contagem }, semFoto] = await Promise.all([
    listarMateriais({ busca: sp.busca, status: sp.status, area: sp.area, falta: sp.falta, pagina }),
    admin ? fotosPendentes() : Promise.resolve(0),
  ])
  const todos = Object.values(contagem).reduce((a, b) => a + (b ?? 0), 0)
  const parametros = { busca: sp.busca, status: sp.status, area: sp.area, falta: sp.falta }

  return (
    <>
      <Cabecalho
        titulo="Materiais"
        descricao="Catálogo único: o material identificado uma vez fica reconhecido (pelo código SAP) e não precisa ser identificado de novo."
        acoes={
          <>
            {admin && semFoto > 0 && <BaixarFotos pendentes={semFoto} />}
            {pode.verGestao(usuario) && (
              <Link href="/materiais/autodeclaracao" className="btn">
                <ClipboardCheck className="size-4" aria-hidden /> Auto declaração
              </Link>
            )}
            {pode.verGestao(usuario) && (
              <Link href="/materiais/sap" className="btn">
                <Scale className="size-4" aria-hidden /> Conferir com SAP
              </Link>
            )}
            {pode.verGestao(usuario) && (
              <a href="/api/exportar-materiais?tipo=catalogo" className="btn">
                <FileSpreadsheet className="size-4" aria-hidden /> Excel
              </a>
            )}
            <Link href="/materiais/fila" className="btn">
              <ListChecks className="size-4" aria-hidden /> Identificar (fila)
            </Link>
            <Link href="/materiais/novo" className="btn btn-primary">
              <Plus className="size-4" aria-hidden /> Novo material
            </Link>
          </>
        }
      />
      <div className="mb-4 space-y-3">
        <Busca placeholder="Nome, código SAP, onde usa ou prateleira (ex.: A8)…" valor={sp.busca} ocultos={{ status: sp.status, area: sp.area, falta: sp.falta }} />
        <Filtros
          base="/materiais"
          parametros={parametros}
          chave="status"
          opcoes={[
            { valor: '', rotulo: `Todos (${numero(todos)})` },
            ...(Object.keys(STATUS_MATERIAL) as StatusMaterial[]).map((s) => ({ valor: s, rotulo: `${STATUS_MATERIAL[s]} (${numero(contagem[s] ?? 0)})` })),
          ]}
        />
        <Filtros
          base="/materiais"
          parametros={parametros}
          chave="area"
          opcoes={[{ valor: '', rotulo: 'Todas as áreas' }, ...Object.entries(AREAS_MATERIAL).map(([valor, rotulo]) => ({ valor, rotulo }))]}
        />
        <Filtros
          base="/materiais"
          parametros={parametros}
          chave="falta"
          opcoes={[
            { valor: '', rotulo: 'Tudo' },
            { valor: 'foto', rotulo: 'Sem foto' },
            { valor: 'codigo', rotulo: 'Contado sem código' },
          ]}
        />
      </div>

      <p className="mb-2 text-xs text-muted">{numero(total)} materiais</p>

      {!linhas.length ? (
        <Vazio texto={todos ? 'Nenhum material neste filtro.' : 'O catálogo ainda está vazio. Os materiais do Inventário GMLC 360 entram pela migração.'} />
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {linhas.map((m) => (
              <li key={m.id}>
                <Link href={`/materiais/${m.id}`} className="card block overflow-hidden transition-colors hover:border-line-strong">
                  <div className="grid aspect-[4/3] place-items-center bg-surface-3">
                    {m.foto_id ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/materiais/foto/${m.foto_id}`} alt={m.nome ?? `Material ${m.id}`} loading="lazy" className="size-full object-cover" />
                    ) : (
                      <ImageOff className="size-6 text-muted" aria-hidden />
                    )}
                  </div>
                  <div className="space-y-1.5 p-3">
                    <p className="truncate text-sm font-medium text-ink">{m.nome || (m.nao_sei ? 'Ninguém soube identificar' : 'Sem nome ainda')}</p>
                    <p className="codigo truncate text-xs text-muted">
                      {m.codigo_sap ? `SAP ${m.codigo_sap}` : 'Sem código SAP'}
                      {m.localizacao ? ` · ${m.localizacao}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      <Selo tom={TOM_STATUS[m.status]} icone={false}>
                        {STATUS_MATERIAL[m.status]}
                      </Selo>
                      {m.divergente && <Selo tom="alerta">Respostas divergentes</Selo>}
                      {m.codigo_repetido && <Selo tom="alerta">Código repetido</Selo>}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Paginacao base="/materiais" parametros={parametros} pagina={pagina} total={total} porPagina={porPagina} />
        </>
      )}
    </>
  )
}
