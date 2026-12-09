'use client'

import Link from 'next/link'
import { useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from 'react'
import { Camera, Check } from 'lucide-react'
import { enviarFoto, escolher, responder, salvar, type Estado } from '@/app/(app)/materiais/acoes'

/** Reduz a foto do celular (que chega com 3–8 MB) para no máximo 1600 px em JPEG, antes de enviar. */
async function redimensionar(arquivo: File, lado = 1600): Promise<File> {
  if (!arquivo.type.startsWith('image/')) return arquivo
  try {
    const img = await createImageBitmap(arquivo, { imageOrientation: 'from-image' })
    const escala = Math.min(1, lado / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * escala)
    canvas.height = Math.round(img.height * escala)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82))
    return blob ? new File([blob], 'foto.jpg', { type: 'image/jpeg' }) : arquivo
  } catch {
    return arquivo
  }
}

/** Envia o formulário pela action, trocando a foto (se houver) pela versão reduzida. */
function useEnvio(acao: (fd: FormData) => void) {
  const [preparando, setPreparando] = useState(false)
  const [, iniciar] = useTransition()
  async function aoEnviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter)
    const foto = fd.get('foto')
    if (foto instanceof File && foto.size > 0) {
      setPreparando(true)
      fd.set('foto', await redimensionar(foto))
      setPreparando(false)
    }
    iniciar(() => acao(fd))
  }
  return { aoEnviar, preparando }
}

function Mensagem({ estado, ok }: { estado: Estado; ok: string }) {
  if (estado?.erro)
    return (
      <p className="text-sm text-crit-ink">
        {estado.erro}
        {estado.existente && (
          <>
            {' '}
            <Link className="underline" href={`/materiais/${estado.existente.id}`}>
              Abrir {estado.existente.nome || `material ${estado.existente.id}`}
            </Link>
          </>
        )}
      </p>
    )
  if (estado?.ok) return <p className="text-sm text-good-ink">{ok}</p>
  return null
}

/** fila = modo da fila rápida: botões "Salvar e próximo" e "Não sei", e avisa quem chamou quando salvou. */
export function FormResposta({ materialId, fila = false, aoResponder }: { materialId: number; fila?: boolean; aoResponder?: () => void }) {
  const [estado, acao, enviando] = useActionState(responder, null)
  const [naoSei, setNaoSei] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const avisar = useRef(aoResponder)
  useEffect(() => {
    avisar.current = aoResponder
  })
  useEffect(() => {
    if (estado?.ok) {
      form.current?.reset()
      setNaoSei(false)
      avisar.current?.()
    }
  }, [estado])

  return (
    <form ref={form} action={acao} className="space-y-3">
      <input type="hidden" name="id" value={materialId} />
      {!fila && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="nao_sei" checked={naoSei} onChange={(e) => setNaoSei(e.target.checked)} /> Não sei o que é
        </label>
      )}
      <fieldset disabled={naoSei} className="grid gap-3 disabled:opacity-50 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="r-nome">
            O que é (nome)
          </label>
          <input id="r-nome" className="input" name="nome" placeholder="Ex.: rolamento 6205" />
        </div>
        <div>
          <label className="label" htmlFor="r-sap">
            Código SAP
          </label>
          <input id="r-sap" className="input" name="codigo_sap" inputMode="numeric" autoComplete="off" />
        </div>
        <div>
          <label className="label" htmlFor="r-onde">
            Onde usa
          </label>
          <input id="r-onde" className="input" name="onde_usa" placeholder="Equipamento, máquina…" />
        </div>
        <div>
          <label className="label" htmlFor="r-qtd">
            Quantidade que tem
          </label>
          <input id="r-qtd" className="input" name="quantidade" type="number" min={0} step="any" />
        </div>
        <div>
          <label className="label" htmlFor="r-un">
            Unidade
          </label>
          <input id="r-un" className="input" name="unidade" placeholder="CDA, M, KG…" />
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="r-obs">
          Observação
        </label>
        <textarea id="r-obs" className="input" name="observacao" rows={2} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={enviando}>
          {enviando ? 'Enviando…' : fila ? 'Salvar e próximo' : 'Enviar resposta'}
        </button>
        {fila && (
          <button className="btn" name="nao_sei" value="on" disabled={enviando} formNoValidate>
            Não sei
          </button>
        )}
        <Mensagem estado={estado} ok={fila ? 'Salvo.' : 'Resposta registrada. Obrigado!'} />
      </div>
    </form>
  )
}

export function BotaoEscolher({ materialId, respostaId }: { materialId: number; respostaId: number }) {
  const [estado, acao, enviando] = useActionState(escolher, null)
  return (
    <form action={acao} className="inline-flex items-center gap-2">
      <input type="hidden" name="id" value={materialId} />
      <input type="hidden" name="resposta" value={respostaId} />
      <button className="btn btn-sm" disabled={enviando}>
        <Check className="size-3.5" aria-hidden /> {enviando ? 'Salvando…' : 'Esta é a certa'}
      </button>
      {estado?.erro && <span className="text-xs text-crit-ink">{estado.erro}</span>}
    </form>
  )
}

type ValoresMaterial = {
  id?: number
  localizacao?: string | null
  nome?: string | null
  codigo_sap?: string | null
  onde_usa?: string | null
  unidade?: string | null
  area?: string
  quantidade_contada?: string | null
  estoque_minimo?: string | null
  estoque_maximo?: string | null
  observacao?: string | null
  status?: string
}

export function FormMaterial({
  material = {},
  areas,
  podeConfirmar,
  comFoto = false,
}: {
  material?: ValoresMaterial
  areas: Record<string, string>
  podeConfirmar: boolean
  comFoto?: boolean
}) {
  const [estado, acao, enviando] = useActionState(salvar, null)
  const { aoEnviar, preparando } = useEnvio(acao)
  const ocupado = enviando || preparando
  const novo = !material.id

  return (
    <form onSubmit={aoEnviar} className="space-y-3">
      {material.id && <input type="hidden" name="id" value={material.id} />}
      {comFoto && (
        <div>
          <label className="label" htmlFor="m-foto">
            Foto
          </label>
          <input id="m-foto" className="input pt-2" name="foto" type="file" accept="image/*" capture="environment" />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="m-nome">
            Nome
          </label>
          <input id="m-nome" className="input" name="nome" defaultValue={material.nome ?? ''} placeholder={novo ? 'Se não souber, deixe em branco' : ''} />
        </div>
        <div>
          <label className="label" htmlFor="m-sap">
            Código SAP
          </label>
          <input id="m-sap" className="input" name="codigo_sap" defaultValue={material.codigo_sap ?? ''} inputMode="numeric" autoComplete="off" />
        </div>
        <div>
          <label className="label" htmlFor="m-area">
            Área
          </label>
          <select id="m-area" className="input" name="area" defaultValue={material.area ?? 'inventario'}>
            {Object.entries(areas).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>
                {rotulo}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="m-onde">
            Onde usa
          </label>
          <input id="m-onde" className="input" name="onde_usa" defaultValue={material.onde_usa ?? ''} />
        </div>
        <div>
          <label className="label" htmlFor="m-un">
            Unidade
          </label>
          <input id="m-un" className="input" name="unidade" defaultValue={material.unidade ?? ''} placeholder="CDA, M, KG…" />
        </div>
        <div>
          <label className="label" htmlFor="m-qtd">
            Quantidade contada
          </label>
          <input id="m-qtd" className="input" name="quantidade_contada" type="number" min={0} step="any" defaultValue={material.quantidade_contada ?? ''} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="m-min">
              Mínimo
            </label>
            <input id="m-min" className="input" name="estoque_minimo" type="number" min={0} step="any" defaultValue={material.estoque_minimo ?? ''} />
          </div>
          <div>
            <label className="label" htmlFor="m-max">
              Máximo
            </label>
            <input id="m-max" className="input" name="estoque_maximo" type="number" min={0} step="any" defaultValue={material.estoque_maximo ?? ''} />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="m-loc">
            Localização (prateleira)
          </label>
          <input id="m-loc" className="input mb-3" name="localizacao" defaultValue={material.localizacao ?? ''} placeholder="Ex.: A8" />
          <label className="label" htmlFor="m-obs">
            Observação
          </label>
          <textarea id="m-obs" className="input" name="observacao" rows={2} defaultValue={material.observacao ?? ''} />
        </div>
      </div>
      {podeConfirmar && material.status !== 'confirmado' && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" name="confirmar" /> Marcar como identificado (os dados acima estão certos)
        </label>
      )}
      <Mensagem estado={estado} ok="Salvo." />
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={ocupado}>
          {ocupado ? 'Salvando…' : novo ? 'Cadastrar' : 'Salvar'}
        </button>
        {estado?.existente && (
          <button className="btn" name="mesmo_assim" value="1" disabled={ocupado}>
            Salvar mesmo assim
          </button>
        )}
      </div>
    </form>
  )
}

export function FormFoto({ materialId }: { materialId: number }) {
  const [estado, acao, enviando] = useActionState(enviarFoto, null)
  const { aoEnviar, preparando } = useEnvio(acao)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (estado?.ok) form.current?.reset()
  }, [estado])
  return (
    <form ref={form} onSubmit={aoEnviar} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={materialId} />
      <input className="input w-full pt-2" name="foto" type="file" accept="image/*" capture="environment" aria-label="Foto do material" required />
      <button className="btn" disabled={enviando || preparando}>
        <Camera className="size-4" aria-hidden /> {enviando || preparando ? 'Enviando…' : 'Adicionar foto'}
      </button>
      <Mensagem estado={estado} ok="Foto adicionada." />
    </form>
  )
}

/** Fila rápida. Ao salvar, a action revalida a página e o servidor já devolve o próximo material
 * (o que a pessoa respondeu sai da fila dela); a key remonta o formulário limpo. */
export function RespostaDaFila({ materialId }: { materialId: number }) {
  return <FormResposta key={materialId} materialId={materialId} fila />
}
