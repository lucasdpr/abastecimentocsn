import { revalidatePath } from 'next/cache'
import { lerEstoque } from '@/lib/leitura-sap'
import { abasDoArquivo, PREFIXO_ROBO, respostaRobo, roboAutorizado, tokenRobo } from '@/lib/robo'
import { importarSaldoSap } from '@/lib/sap'

export const maxDuration = 60

/**
 * Estoque do SAP enviado pelo robô (ZMR37 com utilização livre e preço médio; serve MB52 também).
 * multipart: arquivo (xlsx/csv/txt); completo=1 quando é o estoque inteiro (o que não vier fica com saldo zero).
 * Autenticação: "Authorization: Bearer <ROBO_TOKEN>".
 */
export async function POST(request: Request) {
  if (!tokenRobo()) return respostaRobo(503, ['ERRO: robo desligado. Configure ROBO_TOKEN (24+ caracteres) na Vercel.'])
  if (!roboAutorizado(request)) return respostaRobo(401, ['ERRO: chave do robo invalida.'])
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return respostaRobo(400, ['ERRO: envie a planilha no campo "arquivo" (multipart/form-data).'])
  }
  const arquivo = form.get('arquivo')
  if (!(arquivo instanceof File) || !arquivo.size) return respostaRobo(400, ['ERRO: arquivo vazio ou ausente.'])
  try {
    for (const aba of await abasDoArquivo(arquivo)) {
      const lido = lerEstoque(aba)
      if (!lido?.linhas.length) continue
      const r = await importarSaldoSap(lido.linhas, form.get('completo') === '1', PREFIXO_ROBO, arquivo.name)
      revalidatePath('/materiais')
      revalidatePath('/materiais/sap')
      return respostaRobo(200, [
        `OK: estoque de ${r.codigos} materiais (${r.linhas} linhas).`,
        `${r.materiaisAtualizados} materiais do catalogo com saldo atualizado.`,
        `Colunas usadas: ${lido.colunas.join(', ')}`,
      ])
    }
    return respostaRobo(422, ['ERRO: nao achei as colunas de material e utilizacao livre na planilha.'])
  } catch (erro) {
    return respostaRobo(500, [`ERRO: ${erro instanceof Error ? erro.message : 'falha ao importar o estoque'}`])
  }
}
