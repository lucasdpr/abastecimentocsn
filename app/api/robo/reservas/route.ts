import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { lerReservas } from '@/lib/leitura-sap'
import { importarReservas, numeroSol, STATUS_PEDIDO } from '@/lib/pedidos'
import { enviarPushUsuario } from '@/lib/push'
import { abasDoArquivo, respostaRobo, roboAutorizado, tokenRobo } from '@/lib/robo'

export const maxDuration = 60

/**
 * Reservas do SAP (MB24) enviadas pelo robô. Liga cada reserva ao pedido do app pelo "SOL-0001" do texto da reserva
 * e atualiza a situação (ELIMINADO = cancelado; RGF com X = retirado). Avisa no celular quem pediu.
 * multipart: arquivo (xlsx/csv/txt). Autenticação: "Authorization: Bearer <ROBO_TOKEN>".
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
      const lido = lerReservas(aba)
      if (!lido?.linhas.length) continue
      const r = await importarReservas(lido.linhas)
      revalidatePath('/pedidos')
      after(() =>
        Promise.all(
          r.mudaram
            .filter((p) => p.usuario_id)
            .map((p) =>
              enviarPushUsuario(p.usuario_id!, {
                titulo: `Pedido ${numeroSol(p.id)}: ${STATUS_PEDIDO[p.status].toLowerCase()}`,
                corpo:
                  p.status === 'reservada'
                    ? `Reserva ${p.reserva} criada no SAP.`
                    : p.status === 'retirada'
                      ? 'Material baixado no SAP.'
                      : 'A reserva foi eliminada no SAP.',
                url: `/pedidos/${p.id}`,
                tag: `pedido-${p.id}`,
              }),
            ),
        ).catch(() => {}),
      )
      const semTexto = lido.colunas.some((c) => /texto/i.test(c) && !/breve/i.test(c))
        ? []
        : ['AVISO: a planilha nao tem a coluna de texto da reserva; sem ela o app nao liga reserva e pedido.']
      return respostaRobo(200, [
        `OK: ${r.reservas} reservas (${r.itens} itens), ${r.ligadas} ligadas a pedidos do app.`,
        `${r.mudaram.length} pedidos mudaram de situacao.`,
        ...semTexto,
        `Colunas usadas: ${lido.colunas.join(', ')}`,
      ])
    }
    return respostaRobo(422, ['ERRO: nao achei a coluna "Reserva" na planilha.'])
  } catch (erro) {
    return respostaRobo(500, [`ERRO: ${erro instanceof Error ? erro.message : 'falha ao importar as reservas'}`])
  }
}
