'use client'

import Link from 'next/link'
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Camera, History, ImageOff, Link2, Minus, Plus, Printer, RotateCcw, ScanBarcode, ShoppingCart, Tag, Trash2, UserRound, X } from 'lucide-react'
import { confirmarLote, desfazerRetirada, pessoaDaMatricula, salvarProdutoConsumo, vincularCodigoProduto } from '@/app/(app)/consumo/acoes'
import { comEstoque, ESTOQUES, type Estoque } from '@/lib/estoques'
import { DesfazerMovimento } from '@/components/consumo-historico'
import { cn } from '@/lib/utils'

type Produto = {
  id: number
  codigo_barras: string | null
  codigo_sap: string | null
  nome: string | null
  unidade: string | null
  saldo: number
  estoque_minimo: number | null
  foto_id: number | null
}
type Movimento = {
  id: number
  nome: string | null
  delta: number
  saldo: number
  tipo: string
  por: string
  em: string
  desfeito: boolean
  matricula: string | null
  pessoa: string | null
  gerencia: string | null
}
type Item = { id: number; quantidade: number }
type Pessoa = { matricula: string; nome: string; gerencia: string }
type Mensagem = { tipo: 'erro' | 'aviso' } | { tipo: 'ok'; lote: string; resumo: string; desfeito?: boolean }

const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const quando = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})
const diaHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })
const baixo = (p: { saldo: number; estoque_minimo: number | null }) => p.estoque_minimo != null && p.saldo <= p.estoque_minimo
// Mesmo critério do servidor: código de barras exato ou código SAP sem zeros à esquerda.
const normalizarSap = (c: string) => (/^\d+$/.test(c) ? c.replace(/^0+(?=\d)/, '') : c)
const PESSOA_VAZIA: Pessoa = { matricula: '', nome: '', gerencia: '' }

function bipeSom(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = ok ? 1200 : 220
    g.gain.value = 0.08
    o.connect(g)
    g.connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + (ok ? 0.08 : 0.35))
  } catch {
    /* sem áudio */
  }
}

function Foto({ p }: { p: Produto }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-3">
      {p.foto_id ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/materiais/foto/${p.foto_id}`} alt="" className="size-full object-cover" />
      ) : (
        <ImageOff className="size-4 text-muted" aria-hidden />
      )}
    </span>
  )
}

export function Consumo({
  estoque,
  produtos,
  movimentos,
  podeEditar,
  eu,
  meusDados,
  gerencias,
}: {
  estoque: Estoque
  produtos: Produto[]
  movimentos: Movimento[]
  podeEditar: boolean
  eu: string
  meusDados: { nome: string; matricula: string | null }
  gerencias: string[]
}) {
  const [repor, setRepor] = useState(false)
  const [lista, setLista] = useState<Item[]>([])
  const [pessoa, setPessoa] = useState<Pessoa>(PESSOA_VAZIA)
  const [msg, setMsg] = useState<(Mensagem & { texto: string }) | null>(null)
  const [editando, setEditando] = useState<Partial<Produto> | null>(null)
  const [ocupado, iniciar] = useTransition()
  const entrada = useRef<HTMLInputElement>(null)
  const [camera, setCamera] = useState(false)
  const [temCamera, setTemCamera] = useState(false)
  // Sem BarcodeDetector nativo (iPhone, PC), o leitor usa o ZXing em WebAssembly: basta ter câmera.
  useEffect(() => setTemCamera(!!navigator.mediaDevices?.getUserMedia), [])
  useEffect(() => entrada.current?.focus(), [])

  const porId = useMemo(() => new Map(produtos.map((p) => [p.id, p])), [produtos])
  const linhas = lista.map((i) => ({ ...i, p: porId.get(i.id) })).filter((l): l is Item & { p: Produto } => !!l.p)
  const faltando = repor ? [] : linhas.filter((l) => l.quantidade > l.p.saldo)
  const pessoaOk = !!(pessoa.matricula.trim() && pessoa.nome.trim() && pessoa.gerencia.trim())
  const focarBipe = () => setTimeout(() => entrada.current?.focus(), 0)

  function bipar(codigo: string) {
    const c = codigo.trim()
    if (!c) return
    const p = produtos.find((x) => x.codigo_barras === c) ?? produtos.find((x) => x.codigo_sap === normalizarSap(c))
    if (!p) {
      bipeSom(false)
      if (podeEditar) {
        setMsg({ tipo: 'erro', texto: `O código ${c} não está cadastrado.` })
        setEditando({ codigo_barras: c, unidade: 'un', saldo: 0 })
      } else setMsg({ tipo: 'erro', texto: `O código ${c} não está cadastrado. Peça para o abastecimento cadastrar.` })
      return
    }
    bipeSom(true)
    setMsg(null)
    // Bipar de novo o mesmo produto soma 1.
    setLista((l) =>
      l.some((i) => i.id === p.id) ? l.map((i) => (i.id === p.id ? { ...i, quantidade: i.quantidade + 1 } : i)) : [...l, { id: p.id, quantidade: 1 }],
    )
  }

  const mudarQtd = (id: number, q: number) => setLista((l) => l.map((i) => (i.id === id ? { ...i, quantidade: Math.max(1, Math.round(q) || 1) } : i)))

  async function completarPessoa(matricula: string) {
    if (!matricula.trim()) return
    const achou = await pessoaDaMatricula(matricula)
    if (achou) setPessoa((p) => ({ ...p, nome: p.nome || achou.nome || '', gerencia: p.gerencia || achou.gerencia || '' }))
  }

  function confirmar() {
    iniciar(async () => {
      const r = await confirmarLote(lista, repor, pessoa)
      if (!r.ok) {
        bipeSom(false)
        setMsg({ tipo: 'erro', texto: r.erro })
        return
      }
      const quem = `${pessoa.nome.trim()} (${pessoa.matricula.trim().toUpperCase()} · ${pessoa.gerencia.trim().toUpperCase()})`
      const itens = r.itens.map((m) => `${num(Math.abs(m.delta))} ${m.nome ?? ''}`).join(', ')
      setMsg({
        tipo: 'ok',
        lote: r.lote,
        resumo: itens,
        texto: `${repor ? 'Reposição' : 'Retirada'} registrada em ${diaHora.format(new Date(r.itens[0]?.em ?? Date.now()))} para ${quem}.`,
      })
      setLista([])
      setPessoa(PESSOA_VAZIA)
      focarBipe()
    })
  }

  function desfazer(lote: string) {
    iniciar(async () => {
      const r = await desfazerRetirada(lote)
      if (!r.ok) setMsg({ tipo: 'erro', texto: r.erro ?? 'Falha ao desfazer.' })
      else setMsg((m) => (m && m.tipo === 'ok' && m.lote === lote ? { ...m, desfeito: true } : m))
    })
  }

  const acabando = produtos.filter(baixo).length

  return (
    <div className="space-y-4">
      <div className={cn('card space-y-4 border-2 p-4', repor ? 'border-good' : 'border-accent')}>
        {podeEditar && (
          <div role="group" aria-label="Retirada ou reposição" className="grid grid-cols-2 gap-1 rounded-xl bg-surface-3 p-1">
            {[
              { valor: false, rotulo: 'Tirar', Icone: Minus, ativo: 'bg-accent text-white' },
              { valor: true, rotulo: 'Repor', Icone: Plus, ativo: 'bg-good text-white' },
            ].map(({ valor, rotulo, Icone, ativo }) => (
              <button
                key={rotulo}
                type="button"
                aria-pressed={repor === valor}
                onClick={() => {
                  setRepor(valor)
                  setMsg(null)
                  focarBipe()
                }}
                className={cn(
                  'inline-flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-bold tracking-wide uppercase transition-colors',
                  repor === valor ? `${ativo} shadow-card` : 'text-ink-2 hover:text-ink',
                )}
              >
                <Icone className="size-4" aria-hidden /> {rotulo}
              </button>
            ))}
          </div>
        )}

        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
            <span className={cn('grid size-5 place-items-center rounded-full text-xs text-white', repor ? 'bg-good' : 'bg-accent')}>1</span>
            {repor ? 'Bipe o que está chegando' : 'Bipe o que a pessoa está levando'}
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const campo = entrada.current
              const codigo = campo?.value ?? ''
              if (campo) campo.value = ''
              bipar(codigo)
            }}
          >
            <div className="relative flex-1">
              <ScanBarcode className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted" aria-hidden />
              <input
                ref={entrada}
                className="input h-12 pl-11 text-lg"
                placeholder="Bipe aqui"
                autoComplete="off"
                inputMode="numeric"
                aria-label="Código do produto"
              />
            </div>
            {temCamera && (
              <button type="button" className="btn h-12" onClick={() => setCamera(true)} aria-label="Bipar pela câmera">
                <Camera className="size-5" aria-hidden />
                <span className="hidden sm:inline">Câmera</span>
              </button>
            )}
          </form>
          <p className="mt-1.5 text-xs text-muted">Bipar o mesmo produto de novo soma 1. Dá para acertar a quantidade depois, na lista.</p>
        </div>

        {linhas.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {linhas.map(({ id, quantidade, p }) => {
              const falta = !repor && quantidade > p.saldo
              return (
                <li key={id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <Foto p={p} />
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate text-sm font-medium text-ink">{p.nome}</p>
                    <p className={cn('text-xs', falta ? 'font-semibold text-crit-ink' : 'text-muted')}>
                      {falta ? `O app mostra só ${num(p.saldo)} ${p.unidade ?? ''}` : `Tem ${num(p.saldo)} ${p.unidade ?? ''}`}
                    </p>
                  </div>
                  <div className="ml-auto flex items-center gap-1">
                    <button type="button" className="btn size-10 px-0" onClick={() => mudarQtd(id, quantidade - 1)} aria-label={`Uma a menos de ${p.nome}`}>
                      <Minus className="size-4" aria-hidden />
                    </button>
                    <input
                      className={cn('input h-10 w-16 text-center text-lg font-semibold', falta && 'border-crit')}
                      type="number"
                      min={1}
                      step={1}
                      value={quantidade}
                      onChange={(e) => mudarQtd(id, Number(e.target.value))}
                      aria-label={`Quantidade de ${p.nome}`}
                    />
                    <button type="button" className="btn size-10 px-0" onClick={() => mudarQtd(id, quantidade + 1)} aria-label={`Uma a mais de ${p.nome}`}>
                      <Plus className="size-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost size-10 px-0 text-muted"
                      onClick={() => setLista((l) => l.filter((i) => i.id !== id))}
                      aria-label={`Tirar ${p.nome} da lista`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        {linhas.length > 0 && (
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
              <span className={cn('grid size-5 place-items-center rounded-full text-xs text-white', repor ? 'bg-good' : 'bg-accent')}>2</span>
              {repor ? 'Quem está trazendo' : 'Quem está retirando'}
              {meusDados.matricula && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm ml-auto"
                  onClick={async () => {
                    setPessoa((p) => ({ ...p, matricula: meusDados.matricula ?? '', nome: meusDados.nome }))
                    await completarPessoa(meusDados.matricula ?? '')
                  }}
                >
                  <UserRound className="size-3.5" aria-hidden /> Sou eu
                </button>
              )}
            </p>
            <div className="grid gap-2 sm:grid-cols-[10rem_1fr_9rem]">
              <input
                className="input uppercase"
                placeholder="Matrícula"
                aria-label="Matrícula"
                autoComplete="off"
                value={pessoa.matricula}
                onChange={(e) => setPessoa((p) => ({ ...p, matricula: e.target.value }))}
                onBlur={(e) => completarPessoa(e.target.value)}
                onKeyDown={(e) => {
                  // Crachá bipado no leitor também aperta Enter: completa e vai para o nome.
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    completarPessoa(pessoa.matricula)
                    document.getElementById('cs-pessoa-nome')?.focus()
                  }
                }}
              />
              <input
                id="cs-pessoa-nome"
                className="input"
                placeholder="Nome"
                aria-label="Nome"
                autoComplete="off"
                value={pessoa.nome}
                onChange={(e) => setPessoa((p) => ({ ...p, nome: e.target.value }))}
              />
              <input
                className="input uppercase"
                placeholder="Gerência"
                aria-label="Gerência"
                list="cs-gerencias"
                autoComplete="off"
                value={pessoa.gerencia}
                onChange={(e) => setPessoa((p) => ({ ...p, gerencia: e.target.value }))}
              />
              <datalist id="cs-gerencias">
                {[...new Set([...gerencias, 'GMLC', 'GGMA'])].map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
          </div>
        )}

        {linhas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={cn('btn h-12 flex-1 text-base', repor ? 'border-transparent bg-good text-white hover:bg-good' : 'btn-primary')}
              disabled={ocupado || !pessoaOk || faltando.length > 0}
              onClick={confirmar}
            >
              {ocupado ? 'Gravando…' : `Confirmar ${repor ? 'reposição' : 'retirada'} (${linhas.length} ${linhas.length === 1 ? 'item' : 'itens'})`}
            </button>
            <button
              type="button"
              className="btn h-12"
              onClick={() => {
                setLista([])
                setMsg(null)
                focarBipe()
              }}
              disabled={ocupado}
            >
              Limpar
            </button>
            {!pessoaOk && <p className="w-full text-xs text-muted">Preencha matrícula, nome e gerência para confirmar.</p>}
            {faltando.length > 0 && (
              <p className="w-full text-xs text-crit-ink">Tem item com quantidade maior que o estoque do app. Diminua a quantidade ou peça para repor.</p>
            )}
          </div>
        )}

        <div aria-live="polite" className="text-sm">
          {msg?.tipo === 'erro' && <p className="font-medium text-crit-ink">{msg.texto}</p>}
          {msg?.tipo === 'aviso' && <p className="font-medium text-good-ink">{msg.texto}</p>}
          {msg?.tipo === 'ok' && (
            <div
              className={cn(
                'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl p-3',
                msg.desfeito ? 'bg-surface-3 text-muted' : 'bg-good-soft text-good-ink',
              )}
            >
              <p className="min-w-0 flex-1">
                <b>
                  {msg.desfeito ? 'Desfeito: ' : ''}
                  {msg.texto}
                </b>{' '}
                <span className="text-ink-2">{msg.resumo}</span>
              </p>
              {!msg.desfeito && (
                <button type="button" className="btn btn-sm" onClick={() => desfazer(msg.lote)} disabled={ocupado}>
                  <RotateCcw className="size-3.5" aria-hidden /> Desfazer
                </button>
              )}
            </div>
          )}
          {!linhas.length && !msg && <p className="text-muted">Nenhum item bipado ainda.</p>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href={comEstoque('/consumo/historico', estoque)} className="btn">
          <History className="size-4" aria-hidden /> Histórico
        </Link>
        <Link href={comEstoque('/consumo/compras', estoque)} className="btn">
          <ShoppingCart className="size-4" aria-hidden /> Lista de compras
        </Link>
        {podeEditar && (
          <>
            <button type="button" className="btn" onClick={() => setEditando({ unidade: 'un', saldo: 0 })}>
              <Plus className="size-4" aria-hidden /> Novo produto
            </button>
            <Link href={comEstoque('/consumo/etiquetas', estoque)} className="btn">
              <Tag className="size-4" aria-hidden /> Imprimir etiquetas
            </Link>
          </>
        )}
      </div>

      {camera && (
        <LeitorCamera
          aoLer={(codigo) => {
            setCamera(false)
            bipar(codigo)
            focarBipe()
          }}
          fechar={() => setCamera(false)}
        />
      )}

      {editando && (
        <FormProduto
          key={editando.id ?? `novo-${editando.codigo_barras ?? ''}`}
          produto={editando}
          estoque={estoque}
          semCodigo={produtos.filter((p) => !p.codigo_barras)}
          fechar={() => setEditando(null)}
          vinculado={(nome) => {
            setEditando(null)
            setMsg({ tipo: 'aviso', texto: `Código ligado a "${nome ?? 'produto'}". Bipe de novo para colocar na lista.` })
            focarBipe()
          }}
        />
      )}

      {movimentos.length > 0 && (
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3 md:px-5">
            <h2 className="text-[15px] font-semibold text-ink">Últimas movimentações</h2>
            <Link href={comEstoque('/consumo/historico', estoque)} className="text-xs font-semibold text-accent underline-offset-2 hover:underline">
              Ver tudo
            </Link>
          </div>
          <ul className="divide-y divide-line">
            {movimentos.slice(0, 8).map((m) => (
              <li key={m.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2 text-sm md:px-5', m.desfeito && 'line-through opacity-50')}>
                <span className="w-24 text-xs text-muted">{quando.format(new Date(m.em))}</span>
                <b className={cn('w-12', m.delta < 0 ? 'text-crit-ink' : 'text-good-ink')}>
                  {m.delta > 0 ? '+' : ''}
                  {num(m.delta)}
                </b>
                <span className="min-w-0 flex-1 truncate">
                  {m.nome}
                  {m.tipo === 'ajuste' && <span className="text-muted"> (correção)</span>}
                </span>
                <span className="text-xs text-ink-2">
                  {m.pessoa ? (
                    <>
                      <b>{m.pessoa}</b> {m.matricula} · {m.gerencia}
                    </>
                  ) : (
                    m.por.replace(/\s*\(.*\)$/, '')
                  )}
                </span>
                {!m.desfeito && (podeEditar || (m.por === eu && m.tipo !== 'ajuste')) && <DesfazerMovimento id={m.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5 md:px-5">
          <h2 className="text-[15px] font-semibold text-ink">
            Produtos do {ESTOQUES[estoque].toLowerCase()} ({produtos.length})
          </h2>
          {acabando > 0 && (
            <Link href={comEstoque('/consumo/compras', estoque)} className="text-xs font-semibold text-crit-ink underline">
              {acabando} para comprar
            </Link>
          )}
        </div>
        {produtos.length ? (
          <ul className="divide-y divide-line">
            {produtos.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={cn('flex w-full items-center gap-3 px-4 py-3 text-left md:px-5', podeEditar ? 'hover:bg-surface-2' : 'cursor-default')}
                  onClick={() => podeEditar && setEditando(p)}
                  disabled={!podeEditar}
                >
                  <Foto p={p} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{p.nome}</span>
                    <span className="codigo block truncate text-xs text-muted">
                      {[p.codigo_barras, p.codigo_sap && p.codigo_sap !== p.codigo_barras && `SAP ${p.codigo_sap}`].filter(Boolean).join(' · ') || 'sem código'}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className={cn('block text-lg font-bold', baixo(p) ? 'text-crit-ink' : 'text-ink')}>
                      {num(p.saldo)} <small className="text-xs font-normal">{p.unidade}</small>
                    </span>
                    <span className="block text-xs text-muted">
                      {baixo(p) ? <b className="text-crit-ink">COMPRAR</b> : p.estoque_minimo != null ? `mín. ${num(p.estoque_minimo)}` : 'sem mínimo'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-4 text-sm text-muted md:px-5">
            {podeEditar ? 'Nenhum produto ainda. Toque em "Novo produto" ou bipe um código para cadastrar.' : 'Nenhum produto cadastrado ainda.'}
          </p>
        )}
      </section>
    </div>
  )
}

function FormProduto({
  produto,
  estoque,
  semCodigo,
  fechar,
  vinculado,
}: {
  produto: Partial<Produto>
  estoque: Estoque
  semCodigo: Produto[]
  fechar: () => void
  vinculado: (nome: string | null | undefined) => void
}) {
  const [estado, acao, salvando] = useActionState(salvarProdutoConsumo, null)
  const novo = !produto.id
  const [alvo, setAlvo] = useState('')
  const [erroVinculo, setErroVinculo] = useState<string | null>(null)
  const [vinculando, iniciarVinculo] = useTransition()
  const codigoBipado = novo ? produto.codigo_barras : null
  useEffect(() => {
    if (estado?.ok) fechar()
  }, [estado, fechar])

  return (
    <form action={acao} className="card space-y-3 p-4 md:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-ink">{novo ? `Cadastrar produto no ${ESTOQUES[estoque].toLowerCase()}` : 'Editar produto'}</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={fechar} aria-label="Fechar">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {codigoBipado && semCodigo.length > 0 && (
        <div className="space-y-2 rounded-xl border border-accent/30 bg-surface-2 p-3">
          <p className="text-sm text-ink">
            O código <b className="codigo">{codigoBipado}</b> não está cadastrado. Se for um produto que já está na lista sem código, ligue o código a ele em
            vez de cadastrar de novo:
          </p>
          <div className="flex flex-wrap gap-2">
            <select className="input min-w-0 flex-1" value={alvo} onChange={(e) => setAlvo(e.target.value)} aria-label="Produto sem código">
              <option value="">Escolha o produto…</option>
              {semCodigo.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome} ({num(p.saldo)} {p.unidade})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!alvo || vinculando}
              onClick={() =>
                iniciarVinculo(async () => {
                  const r = await vincularCodigoProduto(Number(alvo), codigoBipado)
                  if (r.ok) vinculado(r.nome)
                  else setErroVinculo(r.erro ?? 'Falha ao ligar o código.')
                })
              }
            >
              <Link2 className="size-4" aria-hidden /> {vinculando ? 'Ligando…' : 'Ligar código'}
            </button>
          </div>
          {erroVinculo && <p className="text-sm text-crit-ink">{erroVinculo}</p>}
          <p className="text-xs text-muted">Ou preencha abaixo para cadastrar um produto novo.</p>
        </div>
      )}
      {produto.id && <input type="hidden" name="id" value={produto.id} />}
      <input type="hidden" name="estoque" value={estoque} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="cs-codigo">
            Código de barras (bipe aqui)
          </label>
          <input
            id="cs-codigo"
            className="input"
            name="codigo_barras"
            defaultValue={produto.codigo_barras ?? ''}
            autoFocus={novo && !produto.codigo_barras}
            autoComplete="off"
            // O leitor aperta Enter depois do número: pula para o nome em vez de enviar o formulário.
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                document.getElementById('cs-nome')?.focus()
              }
            }}
          />
        </div>
        <div>
          <label className="label" htmlFor="cs-sap">
            Código SAP (se tiver)
          </label>
          <input id="cs-sap" className="input" name="codigo_sap" defaultValue={produto.codigo_sap ?? ''} autoComplete="off" />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="cs-nome">
            Nome
          </label>
          <input
            id="cs-nome"
            className="input"
            name="nome"
            required
            defaultValue={produto.nome ?? ''}
            placeholder="Ex.: Sabão líquido 5 L"
            autoFocus={!novo || !!produto.codigo_barras}
          />
        </div>
        <div>
          <label className="label" htmlFor="cs-saldo">
            Quantidade em estoque (contada)
          </label>
          <input id="cs-saldo" className="input" name="saldo" type="number" min={0} step="any" defaultValue={produto.saldo ?? 0} />
        </div>
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <div>
            <label className="label" htmlFor="cs-minimo">
              Avisar quando chegar em
            </label>
            <input id="cs-minimo" className="input" name="estoque_minimo" type="number" min={0} step="any" defaultValue={produto.estoque_minimo ?? ''} />
          </div>
          <div>
            <label className="label" htmlFor="cs-unidade">
              Unidade
            </label>
            <input id="cs-unidade" className="input" name="unidade" defaultValue={produto.unidade ?? 'un'} />
          </div>
        </div>
      </div>
      {estado?.erro && <p className="text-sm text-crit-ink">{estado.erro}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {!novo && (
          <button className="btn mr-auto text-crit-ink" name="remover" value="1" disabled={salvando}>
            Tirar da lista
          </button>
        )}
        <button type="button" className="btn" onClick={fechar}>
          Cancelar
        </button>
        <button className="btn btn-primary" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
    </form>
  )
}

export function BotaoImprimir() {
  return (
    <button type="button" className="btn print:hidden" onClick={() => window.print()}>
      <Printer className="size-4" aria-hidden /> Imprimir
    </button>
  )
}

type Detector = { detect: (fonte: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> }
type ClasseDetector = { new (opcoes?: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> }

const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']

/**
 * Detector de código de barras: o do navegador quando existe (Chrome no Android) e, senão (iPhone, PC),
 * o ZXing em WebAssembly servido pelo próprio app (public/zxing), sem depender de CDN na rede da empresa.
 */
async function criarDetector(): Promise<Detector> {
  const nativo = (window as unknown as { BarcodeDetector?: ClasseDetector }).BarcodeDetector
  if (nativo) {
    const suportados = (await nativo.getSupportedFormats?.()) ?? FORMATOS
    const formatos = FORMATOS.filter((f) => suportados.includes(f))
    if (formatos.length) return new nativo({ formats: formatos })
  }
  const { BarcodeDetector, prepareZXingModule, ZXING_WASM_VERSION } = await import('barcode-detector/ponyfill')
  await prepareZXingModule({
    overrides: {
      locateFile: (caminho: string, prefixo: string) => (caminho.endsWith('.wasm') ? `/zxing/zxing_reader-${ZXING_WASM_VERSION}.wasm` : prefixo + caminho),
    },
    fireImmediately: true,
  })
  return new BarcodeDetector({ formats: FORMATOS as never })
}

/** Lê código de barras pela câmera traseira. */
function LeitorCamera({ aoLer, fechar }: { aoLer: (codigo: string) => void; fechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  const ler = useRef(aoLer)
  useEffect(() => {
    ler.current = aoLer
  })

  useEffect(() => {
    let fluxo: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let ativo = true
    ;(async () => {
      try {
        const detector = await criarDetector()
        fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        if (!ativo || !video.current) return
        video.current.srcObject = fluxo
        await video.current.play()
        const procurar = async () => {
          if (!ativo || !video.current) return
          try {
            const [achado] = await detector.detect(video.current)
            if (achado?.rawValue) {
              ativo = false
              ler.current(achado.rawValue.trim())
              return
            }
          } catch {
            /* quadro ainda não pronto */
          }
          timer = setTimeout(procurar, 250)
        }
        procurar()
      } catch (e) {
        setErro(e instanceof Error && e.name === 'NotAllowedError' ? 'Sem permissão para usar a câmera.' : 'Não consegui abrir a câmera.')
      }
    })()
    return () => {
      ativo = false
      clearTimeout(timer)
      fluxo?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Bipar pela câmera">
      <div className="w-full max-w-md space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video ref={video} className="aspect-[3/4] w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-crit/80" />
        </div>
        <p className="text-center text-sm text-white">{erro ?? 'Aponte para o código de barras do produto.'}</p>
        <button type="button" className="btn w-full" onClick={fechar}>
          <X className="size-4" aria-hidden /> Fechar
        </button>
      </div>
    </div>
  )
}
