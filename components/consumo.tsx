'use client'

import Link from 'next/link'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { Camera, ImageOff, Link2, Minus, Plus, Printer, RotateCcw, ScanBarcode, ShoppingCart, Tag, X } from 'lucide-react'
import { biparProduto, desfazerBipe, salvarProdutoConsumo, vincularCodigoProduto } from '@/app/(app)/consumo/acoes'
import type { ResultadoBipe } from '@/lib/consumo'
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
}
type Ultimo = (ResultadoBipe & { desfeito?: boolean }) | { erro: string } | { aviso: string }

const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const quando = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})
const baixo = (p: { saldo: number; estoque_minimo: number | null }) => p.estoque_minimo != null && p.saldo <= p.estoque_minimo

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

export function Consumo({ produtos, movimentos, podeEditar, eu }: { produtos: Produto[]; movimentos: Movimento[]; podeEditar: boolean; eu: string }) {
  const [repor, setRepor] = useState(false)
  const [qtd, setQtd] = useState(1)
  const [ultimo, setUltimo] = useState<Ultimo | null>(null)
  const [editando, setEditando] = useState<Partial<Produto> | null>(null)
  const [verHistorico, setVerHistorico] = useState(false)
  const [ocupado, iniciar] = useTransition()
  const entrada = useRef<HTMLInputElement>(null)
  const [camera, setCamera] = useState(false)
  const [temCamera, setTemCamera] = useState(false)
  // Sem BarcodeDetector nativo (iPhone, PC), o leitor usa o ZXing em WebAssembly: basta ter câmera.
  useEffect(() => setTemCamera(!!navigator.mediaDevices?.getUserMedia), [])

  // O leitor "digita" no campo que estiver com foco: mantém o foco no campo de bipe.
  useEffect(() => {
    if (!editando) entrada.current?.focus()
  }, [editando, ultimo])

  function bipar(codigo: string) {
    iniciar(async () => {
      const r = await biparProduto(codigo, qtd, repor)
      bipeSom(r.ok)
      if (r.ok) {
        setUltimo(r.bipe)
        setQtd(1)
      } else if (r.naoCadastrado && podeEditar) {
        setUltimo({ erro: r.erro })
        setEditando({ codigo_barras: codigo, unidade: 'un', saldo: 0 })
      } else {
        setUltimo({
          erro: r.naoCadastrado ? `${r.erro} Peça para o abastecimento cadastrar.` : r.erro,
        })
      }
    })
  }

  function desfazer(id: number) {
    iniciar(async () => {
      const r = await desfazerBipe(id)
      if (!r.ok) setUltimo({ erro: r.erro ?? 'Falha ao desfazer.' })
      else setUltimo((u) => (u && 'mov_id' in u && u.mov_id === id ? { ...u, desfeito: true, saldo: u.saldo - u.delta } : u))
    })
  }

  const acabando = produtos.filter(baixo).length

  return (
    <div className="space-y-4">
      <div className={cn('card border-2 p-4', repor ? 'border-good' : 'border-accent')}>
        {podeEditar && (
          <div role="group" aria-label="O que a bipada faz" className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-3 p-1">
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
                  setUltimo(null)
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
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
          {repor ? <Plus className="size-4" aria-hidden /> : <ScanBarcode className="size-4" aria-hidden />}
          {repor ? 'Repondo: cada bipada SOMA no estoque' : 'Bipe o produto para TIRAR do estoque'}
        </p>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const campo = entrada.current
            const codigo = campo?.value.trim() ?? ''
            if (campo) campo.value = ''
            if (codigo && !ocupado) bipar(codigo)
          }}
        >
          <input
            ref={entrada}
            className="input min-w-48 flex-1 text-lg"
            placeholder="Bipe aqui"
            autoComplete="off"
            inputMode="numeric"
            aria-label="Código do produto"
          />
          <div className="flex items-center gap-1" title="Quantas de uma vez">
            <button type="button" className="btn size-10 px-0" onClick={() => setQtd((q) => Math.max(1, q - 1))} aria-label="Uma a menos">
              <Minus className="size-4" aria-hidden />
            </button>
            <input
              className="input w-16 text-center text-lg font-semibold"
              type="number"
              min={1}
              step={1}
              value={qtd}
              onChange={(e) => setQtd(Math.max(1, Number(e.target.value) || 1))}
              aria-label="Quantidade de uma vez"
            />
            <button type="button" className="btn size-10 px-0" onClick={() => setQtd((q) => q + 1)} aria-label="Uma a mais">
              <Plus className="size-4" aria-hidden />
            </button>
          </div>
          <button className={cn('btn', repor ? 'border-transparent bg-good text-white hover:bg-good' : 'btn-primary')} disabled={ocupado}>
            {repor ? `Repor ${qtd}` : `Tirar ${qtd}`}
          </button>
        </form>
        <div className="mt-3 min-h-7 text-sm" aria-live="polite">
          {ultimo && 'erro' in ultimo && <p className="font-medium text-crit-ink">{ultimo.erro}</p>}
          {ultimo && 'aviso' in ultimo && <p className="font-medium text-good-ink">{ultimo.aviso}</p>}
          {ultimo && 'mov_id' in ultimo && (
            <div className="flex flex-wrap items-center gap-3">
              <span className={cn('font-bold', ultimo.delta < 0 ? 'text-crit-ink' : 'text-good-ink')}>
                {ultimo.delta > 0 ? '+' : ''}
                {num(ultimo.delta)}
              </span>
              <b className="text-ink">{ultimo.nome}</b>
              <span className="text-ink-2">
                ficou <b>{num(ultimo.saldo)}</b> {ultimo.unidade}
              </span>
              {ultimo.minimo != null && ultimo.saldo <= ultimo.minimo && <span className="font-semibold text-crit-ink">acabando</span>}
              {ultimo.desfeito ? (
                <span className="text-muted">desfeito</span>
              ) : (
                <button type="button" className="btn btn-sm" onClick={() => desfazer(ultimo.mov_id)} disabled={ocupado}>
                  <RotateCcw className="size-3.5" aria-hidden /> Desfazer
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {temCamera && (
          <button type="button" className="btn" onClick={() => setCamera(true)}>
            <Camera className="size-4" aria-hidden /> Bipar pela câmera
          </button>
        )}
        {podeEditar && (
          <>
            <button type="button" className="btn" onClick={() => setEditando({ unidade: 'un', saldo: 0 })}>
              <Plus className="size-4" aria-hidden /> Novo produto
            </button>
          </>
        )}
        <Link href="/consumo/compras" className="btn">
          <ShoppingCart className="size-4" aria-hidden /> Lista de compras
        </Link>
        {podeEditar && (
          <Link href="/consumo/etiquetas" className="btn">
            <Tag className="size-4" aria-hidden /> Imprimir etiquetas
          </Link>
        )}
      </div>

      {camera && (
        <LeitorCamera
          aoLer={(codigo) => {
            setCamera(false)
            bipar(codigo)
          }}
          fechar={() => setCamera(false)}
        />
      )}

      {editando && (
        <FormProduto
          key={editando.id ?? `novo-${editando.codigo_barras ?? ''}`}
          produto={editando}
          semCodigo={produtos.filter((p) => !p.codigo_barras)}
          fechar={() => setEditando(null)}
          vinculado={(nome) => {
            setEditando(null)
            setUltimo({ aviso: `Código ligado a "${nome ?? 'produto'}". Bipe de novo para ${repor ? 'repor' : 'tirar'}.` })
          }}
        />
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5 md:px-5">
          <h2 className="text-[15px] font-semibold text-ink">Produtos ({produtos.length})</h2>
          {acabando > 0 && (
            <Link href="/consumo/compras" className="text-xs font-semibold text-crit-ink underline">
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
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface-3">
                    {p.foto_id ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/api/materiais/foto/${p.foto_id}`} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageOff className="size-4 text-muted" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{p.nome}</span>
                    <span className="codigo block truncate text-xs text-muted">
                      {[p.codigo_barras, p.codigo_sap && `SAP ${p.codigo_sap}`].filter(Boolean).join(' · ') || 'sem código'}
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

      <div>
        <button type="button" className="btn" onClick={() => setVerHistorico((v) => !v)}>
          {verHistorico ? 'Esconder histórico' : 'Ver quem tirou o quê'}
        </button>
        {verHistorico && (
          <ul className="card mt-3 divide-y divide-line">
            {movimentos.length ? (
              movimentos.map((m) => (
                <li key={m.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm', m.desfeito && 'line-through opacity-50')}>
                  <span className="w-24 text-xs text-muted">{quando.format(new Date(m.em))}</span>
                  <b className={cn('w-14', m.delta < 0 ? 'text-crit-ink' : 'text-good-ink')}>
                    {m.delta > 0 ? '+' : ''}
                    {num(m.delta)}
                  </b>
                  <span className="min-w-0 flex-1">
                    {m.nome} · <b>{m.por.replace(/\s*\(.*\)$/, '')}</b>
                    {m.tipo === 'ajuste' && <span className="text-muted"> (correção)</span>} <small className="text-muted">ficou {num(m.saldo)}</small>
                  </span>
                  {!m.desfeito && m.tipo !== 'ajuste' && (podeEditar || m.por === eu) && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => desfazer(m.id)} disabled={ocupado}>
                      Desfazer
                    </button>
                  )}
                </li>
              ))
            ) : (
              <li className="px-4 py-3 text-sm text-muted">Nada ainda.</li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}

function FormProduto({
  produto,
  semCodigo,
  fechar,
  vinculado,
}: {
  produto: Partial<Produto>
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
        <h2 className="text-[15px] font-semibold text-ink">{novo ? 'Cadastrar produto' : 'Editar produto'}</h2>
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
