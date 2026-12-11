import Link from 'next/link'
import { ArrowLeft, FileSpreadsheet } from 'lucide-react'
import { AbasEstoque } from '@/components/abas-estoque'
import { Cabecalho, Paginacao, Vazio } from '@/components/ui'
import { DesfazerMovimento } from '@/components/consumo-historico'
import { estoqueFixo, exigirUsuario, pode } from '@/lib/auth'
import { historicoConsumo } from '@/lib/consumo'
import { comEstoque, DESCRICAO_ESTOQUE, estoqueDe } from '@/lib/estoques'
import { numero } from '@/lib/formato'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Histórico do consumo' }

type Params = { estoque?: string; de?: string; ate?: string; busca?: string; pessoa?: string; gerencia?: string; tipo?: string; pagina?: string }

const TIPOS: Record<string, string> = { baixa: 'Retirada', reposicao: 'Reposição', ajuste: 'Correção' }
const quando = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

export default async function PaginaHistorico({ searchParams }: { searchParams: Promise<Params> }) {
  const usuario = await exigirUsuario()
  const sp = await searchParams
  const pagina = Math.max(1, Number(sp.pagina) || 1)
  const fixo = estoqueFixo(usuario)
  const estoque = fixo ?? estoqueDe(sp.estoque)
  const { linhas, total, porPagina, tirado, reposto } = await historicoConsumo({ ...sp, estoque, pagina })
  const filtros = { de: sp.de, ate: sp.ate, busca: sp.busca, pessoa: sp.pessoa, gerencia: sp.gerencia, tipo: sp.tipo }
  const parametros = {
    estoque: estoque === 'quartinho' ? undefined : estoque,
    de: sp.de,
    ate: sp.ate,
    busca: sp.busca,
    pessoa: sp.pessoa,
    gerencia: sp.gerencia,
    tipo: sp.tipo,
  }
  const filtrando = Object.values(filtros).some(Boolean)
  const eu = usuario.matricula ? `${usuario.nome} (${usuario.matricula})` : usuario.nome
  const podeTodos = pode.gerirConsumo(usuario, estoque)
  const { tipo: mov, ...outros } = parametros
  const excel = new URLSearchParams(Object.entries({ tipo: 'consumo', mov, ...outros }).filter(([, v]) => v) as [string, string][])

  return (
    <>
      <Link href={comEstoque('/consumo', estoque)} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Consumo
      </Link>
      <Cabecalho
        sobre={DESCRICAO_ESTOQUE[estoque]}
        titulo="Histórico"
        descricao="Quem retirou ou trouxe o quê, quando e quem registrou. Filtre por período, produto, pessoa ou gerência."
        acoes={
          pode.verGestao(usuario) || fixo ? (
            <a href={`/api/exportar-materiais?${excel}`} className="btn">
              <FileSpreadsheet className="size-4" aria-hidden /> Excel
            </a>
          ) : undefined
        }
      />

      {!fixo && <AbasEstoque caminho="/consumo/historico" atual={estoque} />}
      <form className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[repeat(3,1fr)_auto]" role="search">
        {estoque !== 'quartinho' && <input type="hidden" name="estoque" value={estoque} />}
        <label className="text-xs text-muted">
          De
          <input className="input mt-1" type="date" name="de" defaultValue={sp.de} />
        </label>
        <label className="text-xs text-muted">
          Até
          <input className="input mt-1" type="date" name="ate" defaultValue={sp.ate} />
        </label>
        <label className="text-xs text-muted">
          Tipo
          <select className="input mt-1" name="tipo" defaultValue={sp.tipo ?? ''}>
            <option value="">Todos</option>
            {Object.entries(TIPOS).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <span className="hidden lg:block" />
        <label className="text-xs text-muted">
          Produto
          <input className="input mt-1" name="busca" defaultValue={sp.busca} placeholder="Nome ou código" />
        </label>
        <label className="text-xs text-muted">
          Pessoa
          <input className="input mt-1" name="pessoa" defaultValue={sp.pessoa} placeholder="Matrícula ou nome" />
        </label>
        <label className="text-xs text-muted">
          Gerência
          <input className="input mt-1 uppercase" name="gerencia" defaultValue={sp.gerencia} placeholder="Ex.: GMLC" />
        </label>
        <div className="flex items-end gap-2">
          <button className="btn btn-primary">Filtrar</button>
          {filtrando && (
            <Link href={comEstoque('/consumo/historico', estoque)} className="btn">
              Limpar
            </Link>
          )}
        </div>
      </form>

      <p className="mb-2 text-xs text-muted">
        {numero(total)} {total === 1 ? 'movimento' : 'movimentos'}
        {tirado ? ` · ${numero(tirado)} un retiradas` : ''}
        {reposto ? ` · ${numero(reposto)} un repostas` : ''}
      </p>

      {!linhas.length ? (
        <Vazio texto={filtrando ? 'Nada neste filtro.' : 'Nenhuma retirada ou reposição ainda.'} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="tabela">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Produto</th>
                <th className="text-right">Qtd</th>
                <th>Quem retirou / trouxe</th>
                <th>Gerência</th>
                <th className="text-right">Ficou</th>
                <th>Registrado por</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {linhas.map((m) => {
                const delta = Number(m.delta)
                return (
                  <tr key={m.id} className={cn(m.desfeito && 'line-through opacity-50')}>
                    <td className="text-xs whitespace-nowrap text-muted">{quando.format(new Date(m.em))}</td>
                    <td>
                      <span className="block max-w-72 truncate">{m.nome}</span>
                      <span className="codigo text-xs text-muted">{m.codigo_sap ?? ''}</span>
                    </td>
                    <td className={cn('text-right font-semibold whitespace-nowrap', delta < 0 ? 'text-crit-ink' : 'text-good-ink')}>
                      {delta > 0 ? '+' : ''}
                      {numero(delta)} <span className="text-xs font-normal text-muted">{m.unidade}</span>
                      <span className="block text-[11px] font-normal text-muted">{TIPOS[m.tipo]}</span>
                    </td>
                    <td>
                      {m.pessoa ? (
                        <>
                          <span className="block">{m.pessoa}</span>
                          <span className="codigo text-xs text-muted">{m.matricula}</span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">{m.gerencia ?? '—'}</td>
                    <td className="text-right">{numero(Number(m.saldo))}</td>
                    <td className="text-xs text-ink-2">{m.por}</td>
                    <td>{!m.desfeito && (podeTodos || (m.por === eu && m.tipo !== 'ajuste')) && <DesfazerMovimento id={m.id} />}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Paginacao base="/consumo/historico" parametros={parametros} pagina={pagina} total={total} porPagina={porPagina} />
    </>
  )
}
