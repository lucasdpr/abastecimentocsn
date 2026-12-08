import { VERSAO_APP } from '@/lib/versao'

// O app aberto no celular/computador compara esta versão com a que carregou para mostrar o botão "Atualizar".
export function GET() {
  return Response.json({ versao: VERSAO_APP }, { headers: { 'cache-control': 'no-store, max-age=0' } })
}
