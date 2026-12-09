'use client'

import { useActionState, useRef, useState, useTransition } from 'react'
import { Check } from 'lucide-react'
import { preencherVaziosAuto, salvarCampoAuto } from '@/app/(app)/materiais/autodeclaracao/acoes'
import type { CampoAutodeclaracao, LinhaAutodeclaracao } from '@/lib/autodeclaracao'
import { cn } from '@/lib/utils'

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Uma linha editável: cada campo salva sozinho ao sair dele (ou ao escolher na lista). */
export function LinhaAuto({ m, podeEditar }: { m: LinhaAutodeclaracao; podeEditar: boolean }) {
  const [valores, setValores] = useState({
    gerencia: m.gerencia ?? '',
    tipo_material: m.tipo_material ?? '',
    definicao: m.definicao ?? '',
    data_aplicacao: m.data_aplicacao ? String(m.data_aplicacao).slice(0, 10) : '',
    ordem_manutencao: m.ordem_manutencao ?? '',
    tipo_evento: m.tipo_evento ?? '',
    motivo_devolucao: m.motivo_devolucao ?? '',
  })
  // Último valor gravado de cada campo: só salva quando mudou de verdade.
  const gravado = useRef({ ...valores })
  const [salvo, setSalvo] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [, iniciar] = useTransition()
  const salvar = (campo: CampoAutodeclaracao, valor: string) =>
    iniciar(async () => {
      const r = await salvarCampoAuto(m.id, campo, valor || null)
      if (r.erro) setErro(r.erro)
      else {
        gravado.current = { ...gravado.current, [campo]: valor }
        setErro(null)
        setSalvo(campo)
        setTimeout(() => setSalvo((s) => (s === campo ? null : s)), 1500)
      }
    })
  const campo = (nome: CampoAutodeclaracao, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      className="input h-9 min-w-24 px-2 text-xs"
      value={valores[nome]}
      disabled={!podeEditar}
      onChange={(e) => setValores((v) => ({ ...v, [nome]: e.target.value }))}
      onBlur={(e) => e.target.value !== gravado.current[nome] && salvar(nome, e.target.value)}
      {...props}
    />
  )
  const lista = (nome: 'tipo_material' | 'definicao', opcoes: Record<string, string>) => (
    <select
      className={cn('input h-9 min-w-28 px-2 text-xs', !valores[nome] && 'border-warn')}
      value={valores[nome]}
      disabled={!podeEditar}
      onChange={(e) => {
        setValores((v) => ({ ...v, [nome]: e.target.value }))
        salvar(nome, e.target.value)
      }}
    >
      <option value="">—</option>
      {Object.entries(opcoes).map(([v, r]) => (
        <option key={v} value={v}>
          {r}
        </option>
      ))}
    </select>
  )
  const qtd = m.quantidade == null ? null : Number(m.quantidade)
  const unit = m.valor_unitario == null ? null : Number(m.valor_unitario)
  const devolver = valores.definicao === 'devolver'
  const aplicar = valores.definicao === 'aplicar'

  return (
    <tr>
      <td className="whitespace-nowrap">{campo('gerencia', { className: 'input h-9 w-20 px-2 text-xs', placeholder: 'G' })}</td>
      <td>{lista('tipo_material', { consumo: 'Consumo', sobressalente: 'Sobressalente' })}</td>
      <td className="codigo text-xs whitespace-nowrap">{m.codigo_sap ?? <span className="text-warn-ink">sem código</span>}</td>
      <td className="min-w-56">
        <a href={`/materiais/${m.id}`} className="text-ink hover:underline">
          {m.nome ?? `Material ${m.id}`}
        </a>
      </td>
      <td className="text-right whitespace-nowrap">
        {qtd == null ? '—' : qtd.toLocaleString('pt-BR')} <span className="text-xs text-muted">{m.unidade ?? ''}</span>
      </td>
      <td>{lista('definicao', { aplicar: 'Aplicar', devolver: 'Devolver' })}</td>
      <td>{campo('data_aplicacao', { type: 'date', className: cn('input h-9 px-2 text-xs', !aplicar && 'opacity-50') })}</td>
      <td>{campo('ordem_manutencao', { inputMode: 'numeric', className: cn('input h-9 w-28 px-2 text-xs', !aplicar && 'opacity-50') })}</td>
      <td>{campo('tipo_evento', { list: 'eventos', className: 'input h-9 w-40 px-2 text-xs' })}</td>
      <td>
        {campo('motivo_devolucao', {
          className: cn('input h-9 w-44 px-2 text-xs', devolver && !valores.motivo_devolucao && 'border-warn', !devolver && 'opacity-50'),
        })}
      </td>
      <td className="text-right text-xs whitespace-nowrap">{unit == null ? '—' : brl.format(unit)}</td>
      <td className="text-right text-xs whitespace-nowrap">
        {unit == null || qtd == null ? '—' : brl.format(unit * qtd)}
        {salvo && <Check className="ml-1 inline size-3.5 text-good-ink" aria-label="Salvo" />}
        {erro && <span className="block text-crit-ink">{erro}</span>}
      </td>
    </tr>
  )
}

/** Preencher G ou Tipo de evento de uma vez em todos os que estão vazios. */
export function PreencherVazios() {
  const [estado, acao, salvando] = useActionState(preencherVaziosAuto, null)
  return (
    <form action={acao} className="flex flex-wrap items-end gap-2">
      <div>
        <label className="label" htmlFor="pv-campo">
          Preencher em todos que estão vazios
        </label>
        <select id="pv-campo" name="campo" className="input w-44">
          <option value="gerencia">G (gerência)</option>
          <option value="tipo_evento">Tipo de evento</option>
          <option value="tipo_material">Tipo de material</option>
          <option value="definicao">Definição</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="pv-valor">
          Valor
        </label>
        <input id="pv-valor" name="valor" className="input w-56" list="eventos" placeholder="Ex.: GMLC, Revisão Dezembro" />
      </div>
      <button className="btn" disabled={salvando}>
        {salvando ? 'Preenchendo…' : 'Preencher'}
      </button>
      {estado?.ok && <span className="text-sm text-good-ink">{estado.n} preenchidos.</span>}
      {estado?.erro && <span className="text-sm text-crit-ink">{estado.erro}</span>}
      <p className="w-full text-xs text-muted">Para Tipo de material use consumo ou sobressalente; para Definição use aplicar ou devolver.</p>
    </form>
  )
}
