'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { exigirUsuario, pode, type Usuario } from '@/lib/auth'
import { baixarFotosPendentes } from '@/lib/materiais'
import { importarSaldoSap, type LinhaSap } from '@/lib/sap'
import { aplicarLevantamento, conferirLevantamento, type Conferencia } from '@/lib/levantamento'
import type { LinhaLevantamento } from '@/lib/leitura-levantamento'
import {
  adicionarFoto,
  escolherResposta,
  materialComCodigo,
  novoMaterial,
  responderMaterial,
  salvarMaterial,
  type DadosMaterial,
  type Foto,
} from '@/lib/identificacao'

export type ResultadoFotos = { ok?: boolean; erro?: string; baixadas?: number; faltam?: number; erros?: string[] } | null

/** Baixa um lote das fotos do Inventário GMLC 360 que ainda não estão no banco. Só administrador. */
export async function baixarFotosInventario(_anterior: ResultadoFotos): Promise<ResultadoFotos> {
  await exigirUsuario(pode.administrar)
  try {
    const r = await baixarFotosPendentes()
    revalidatePath('/materiais')
    return { ok: true, ...r }
  } catch (erro) {
    return { erro: erro instanceof Error ? erro.message : 'Falha ao baixar as fotos.' }
  }
}

export type Estado = { ok?: boolean; erro?: string; existente?: { id: number; nome: string | null } } | null

const quem = (u: Usuario) => (u.matricula ? `${u.nome} (${u.matricula})` : u.nome)
const mensagem = (erro: unknown, padrao: string) => (erro instanceof Error ? erro.message : padrao)
const txt = (form: FormData, campo: string) => String(form.get(campo) ?? '').trim() || null
function num(form: FormData, campo: string) {
  const t = String(form.get(campo) ?? '')
    .trim()
    .replace(',', '.')
  return t === '' ? null : Number(t)
}
const idDe = (form: FormData) => {
  const id = Number(form.get('id'))
  if (!Number.isInteger(id) || id <= 0) throw new Error('Material inválido.')
  return id
}

async function fotoDe(form: FormData): Promise<Foto | null> {
  const arquivo = form.get('foto')
  if (!(arquivo instanceof File) || arquivo.size === 0) return null
  return { tipo: arquivo.type || 'image/jpeg', dados: Buffer.from(await arquivo.arrayBuffer()) }
}

function dadosMaterial(form: FormData): DadosMaterial {
  return {
    nome: txt(form, 'nome'),
    codigo_sap: txt(form, 'codigo_sap'),
    onde_usa: txt(form, 'onde_usa'),
    unidade: txt(form, 'unidade'),
    area: txt(form, 'area') ?? 'inventario',
    quantidade_contada: num(form, 'quantidade_contada'),
    estoque_minimo: num(form, 'estoque_minimo'),
    estoque_maximo: num(form, 'estoque_maximo'),
    observacao: txt(form, 'observacao'),
    localizacao: txt(form, 'localizacao'),
  }
}

/** Qualquer pessoa logada responde "o que é isto?". */
export async function responder(_anterior: Estado, form: FormData): Promise<Estado> {
  const usuario = await exigirUsuario()
  try {
    const id = idDe(form)
    await responderMaterial(
      id,
      {
        nome: txt(form, 'nome'),
        codigo_sap: txt(form, 'codigo_sap'),
        onde_usa: txt(form, 'onde_usa'),
        quantidade: num(form, 'quantidade'),
        unidade: txt(form, 'unidade'),
        observacao: txt(form, 'observacao'),
        nao_sei: form.get('nao_sei') === 'on',
      },
      quem(usuario),
    )
    revalidatePath(`/materiais/${id}`)
    revalidatePath('/materiais')
    return { ok: true }
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao enviar a resposta.') }
  }
}

/** Quem edita o estoque escolhe a resposta certa: ela passa a valer para o catálogo. */
export async function escolher(_anterior: Estado, form: FormData): Promise<Estado> {
  await exigirUsuario(pode.editar)
  try {
    const id = idDe(form)
    await escolherResposta(id, Number(form.get('resposta')))
    revalidatePath(`/materiais/${id}`)
    revalidatePath('/materiais')
    return { ok: true }
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao escolher a resposta.') }
  }
}

/** Edita (quem controla o estoque) ou cadastra material novo (qualquer pessoa logada; só quem edita cadastra já confirmado). */
export async function salvar(_anterior: Estado, form: FormData): Promise<Estado> {
  const usuario = await exigirUsuario()
  const editor = pode.editar(usuario)
  const id = Number(form.get('id')) || 0
  let novoId = 0
  try {
    const dados = dadosMaterial(form)
    if (form.get('mesmo_assim') !== '1') {
      const outro = await materialComCodigo(dados.codigo_sap, id)
      if (outro) return { erro: 'Já existe material com este código SAP.', existente: outro }
    }
    if (id) {
      if (!editor) return { erro: 'Só o abastecimento edita o material. Mande sua resposta no formulário "O que é isto?".' }
      await salvarMaterial(id, dados, form.get('confirmar') === 'on')
      revalidatePath(`/materiais/${id}`)
      revalidatePath('/materiais')
      return { ok: true }
    }
    novoId = await novoMaterial(dados, await fotoDe(form), editor && form.get('confirmar') === 'on', quem(usuario))
    revalidatePath('/materiais')
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao salvar.') }
  }
  redirect(`/materiais/${novoId}`)
}

export async function enviarFoto(_anterior: Estado, form: FormData): Promise<Estado> {
  await exigirUsuario()
  try {
    const id = idDe(form)
    const foto = await fotoDe(form)
    if (!foto) return { erro: 'Escolha ou tire uma foto.' }
    await adicionarFoto(id, foto)
    revalidatePath(`/materiais/${id}`)
    revalidatePath('/materiais')
    return { ok: true }
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao enviar a foto.') }
  }
}

export type ResultadoSap = { ok?: boolean; erro?: string; codigos?: number; linhas?: number; materiaisAtualizados?: number } | null

/** Importa o relatório de estoque do SAP (linhas já lidas no navegador). Só quem edita o estoque. */
export async function importarSap(linhas: LinhaSap[], completo: boolean, arquivo: string): Promise<ResultadoSap> {
  const usuario = await exigirUsuario(pode.editar)
  try {
    if (!Array.isArray(linhas) || linhas.length > 50_000) return { erro: 'Relatório vazio ou grande demais.' }
    const r = await importarSaldoSap(linhas, completo, quem(usuario), String(arquivo).slice(0, 200))
    revalidatePath('/materiais')
    revalidatePath('/materiais/sap')
    return { ok: true, ...r }
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao importar o relatório.') }
  }
}

export type ResultadoLevantamento = {
  erro?: string
  conferencia?: Conferencia
  gravado?: { mudancas: number; materiais: number; avisos: string[]; naoEncontrados: number }
} | null

/** Planilha de levantamento preenchida: confere (gravar = false) ou grava as mudanças. Só quem edita o estoque. */
export async function enviarLevantamento(linhas: LinhaLevantamento[], gravar: boolean, arquivo: string): Promise<ResultadoLevantamento> {
  const usuario = await exigirUsuario(pode.editar)
  try {
    if (!Array.isArray(linhas) || !linhas.length || linhas.length > 5000) return { erro: 'Planilha vazia ou grande demais.' }
    const limpas = linhas
      .filter((l) => Number.isInteger(l?.id) && l.id > 0)
      .map((l) => ({
        id: l.id,
        codigo: l.codigo ? String(l.codigo).slice(0, 40) : null,
        prateleira: l.prateleira ? String(l.prateleira).slice(0, 60) : null,
        quantidade: typeof l.quantidade === 'number' && Number.isFinite(l.quantidade) && l.quantidade >= 0 ? l.quantidade : null,
      }))
    if (!gravar) return { conferencia: await conferirLevantamento(limpas) }
    const gravado = await aplicarLevantamento(limpas, quem(usuario), String(arquivo).slice(0, 120))
    revalidatePath('/materiais')
    revalidatePath('/materiais/sap')
    return { gravado }
  } catch (erro) {
    return { erro: mensagem(erro, 'Falha ao ler a planilha de levantamento.') }
  }
}
