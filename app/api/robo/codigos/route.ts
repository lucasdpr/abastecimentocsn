import { codigosCatalogo } from '@/lib/pedidos'
import { respostaRobo, roboAutorizado, tokenRobo } from '@/lib/robo'

/** Códigos SAP do catálogo, um por linha, para o robô colar na ZMR37. Autenticação: "Authorization: Bearer <ROBO_TOKEN>". */
export async function GET(request: Request) {
  if (!tokenRobo()) return respostaRobo(503, ['ERRO: robo desligado.'])
  if (!roboAutorizado(request)) return respostaRobo(401, ['ERRO: chave do robo invalida.'])
  const codigos = await codigosCatalogo()
  return new Response(codigos.join('\r\n') + '\r\n', { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
}
