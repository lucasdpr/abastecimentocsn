// Migra o Inventário GMLC 360 (Supabase) para o catálogo de materiais do Neon. Pode rodar de novo: não duplica.
//
//   SUPABASE_KEY=<chave anon, em supa.js do inventário> INVENTARIO_TOKEN=<token do link do lote> DATABASE_URL=<neon> \
//     node scripts/migrar-inventario.mjs respostas.json [--gravar]
//
// Sem --gravar é só um ensaio (mostra o que faria e não grava nada).
// respostas.json: lista de listas [id, item_id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, nao_sei, por, em],
// exportada da tabela inv_respostas (o Supabase só entrega essa tabela a administrador).
// O script imprime um checksum das respostas; compare com o do Supabase (SQL no PR) antes de gravar.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'https://wiujtvcmikrwnsxkpztv.supabase.co'
// Chave pública (anon): é a mesma que está em supa.js no repositório do inventário.
const SUPABASE_KEY = process.env.SUPABASE_KEY
const token = process.env.INVENTARIO_TOKEN
const url = process.env.DATABASE_URL
const [arquivoRespostas, ...flags] = process.argv.slice(2)
const gravar = flags.includes('--gravar')
if (!SUPABASE_KEY || !token || !url || !arquivoRespostas) {
  console.error('Uso: SUPABASE_KEY=… INVENTARIO_TOKEN=… DATABASE_URL=… node scripts/migrar-inventario.mjs respostas.json [--gravar]')
  process.exit(1)
}

const sem = (v) => (v === null || v === undefined ? '' : String(v))
const fixo3 = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toFixed(3))
const normalizarCodigo = (c) => {
  const t = sem(c).trim()
  if (!t) return null
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t
}
const vazioParaNulo = (v) => (sem(v).trim() === '' ? null : sem(v).trim())

// 1) Itens (função pública do Supabase, precisa do token do lote)
const resp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/inv_publico`, {
  method: 'POST',
  headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_token: token }),
})
if (!resp.ok) throw new Error(`Supabase recusou (${resp.status}): ${await resp.text()}`)
const { lote, itens } = await resp.json()

// 2) Respostas
const respostas = JSON.parse(readFileSync(arquivoRespostas, 'utf8')).map(
  ([id, item_id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, nao_sei, por, em]) => ({ id, item_id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, nao_sei, por, em }),
)
const checksum = createHash('md5')
  .update(
    [...respostas]
      .sort((a, b) => a.id - b.id)
      .map((r) => [r.id, r.item_id, sem(r.nome), sem(r.codigo_sap), sem(r.onde_usa), fixo3(r.quantidade), sem(r.unidade), sem(r.observacao), r.nao_sei, r.por, sem(r.em).slice(0, 26)].join('|'))
      .join('\n'),
  )
  .digest('hex')

const idsItens = new Set(itens.map((i) => i.id))
const soltas = respostas.filter((r) => !idsItens.has(r.item_id))
const porItem = new Map()
for (const r of respostas) porItem.set(r.item_id, (porItem.get(r.item_id) ?? 0) + 1)

console.log(`Lote: ${lote.nome} (id ${lote.id})`)
console.log(`Itens: ${itens.length} | com foto: ${itens.filter((i) => i.foto_path).length}`)
console.log(`Respostas: ${respostas.length} (de itens que não vêm no lote: ${soltas.length}) | checksum: ${checksum}`)

// 3) Fotos (bucket público)
const fotos = new Map()
for (const i of itens) {
  if (!i.foto_path) continue
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/public/inv-fotos/${i.foto_path}`)
  if (!r.ok) throw new Error(`Foto ${i.foto_path}: HTTP ${r.status}`)
  fotos.set(i.foto_path, { tipo: r.headers.get('content-type') ?? 'image/jpeg', dados: Buffer.from(await r.arrayBuffer()) })
}
const mb = [...fotos.values()].reduce((s, f) => s + f.dados.length, 0) / 1024 / 1024
console.log(`Fotos baixadas: ${fotos.size} (${mb.toFixed(1)} MB)`)

const statusDe = (i) => (i.confirmado ? 'confirmado' : (porItem.get(i.id) ?? 0) > 0 || sem(i.nome).trim() || i.nao_sei ? 'respondido' : 'pendente')
const resumo = { confirmado: 0, respondido: 0, pendente: 0 }
for (const i of itens) resumo[statusDe(i)]++
console.log('Status que entram:', resumo)

if (!gravar) {
  console.log('\nEnsaio: nada foi gravado. Rode com --gravar para migrar.')
  process.exit(0)
}

// 4) Grava no Neon, tudo ou nada
const schema = /SCHEMA_MATERIAIS = `([\s\S]*?)`/.exec(readFileSync(new URL('../lib/materiais.ts', import.meta.url), 'utf8'))[1]
const client = new pg.Client({ connectionString: url, ssl: /sslmode=require|neon\.tech/.test(url) ? { rejectUnauthorized: false } : undefined })
await client.connect()
try {
  await client.query('begin')
  await client.query(schema)
  const idMaterial = new Map()
  let novos = 0
  for (const i of itens) {
    const r = await client.query(
      `insert into materiais (codigo_sap, nome, unidade, onde_usa, area, status, nao_sei, quantidade_contada, observacao, lote, numero_no_lote, origem_id)
       values ($1, $2, $3, $4, 'inventario', $5, $6, $7, $8, $9, $10, $11)
       on conflict (origem_id) do update set atualizado_em = materiais.atualizado_em
       returning id, (xmax = 0) as novo`,
      [normalizarCodigo(i.codigo_sap), vazioParaNulo(i.nome), vazioParaNulo(i.unidade), vazioParaNulo(i.onde_usa), statusDe(i), !!i.nao_sei, i.quantidade ?? null, vazioParaNulo(i.observacao), lote.nome, i.numero, `inventario-gmlc360:item:${i.id}`],
    )
    idMaterial.set(i.id, r.rows[0].id)
    if (r.rows[0].novo) novos++
  }
  let fotosNovas = 0
  for (const i of itens) {
    const foto = fotos.get(i.foto_path)
    if (!foto) continue
    const r = await client.query(
      `insert into material_fotos (material_id, tipo, dados, principal, origem_caminho) values ($1, $2, $3, true, $4) on conflict (origem_caminho) do nothing`,
      [idMaterial.get(i.id), foto.tipo, foto.dados, i.foto_path],
    )
    fotosNovas += r.rowCount
  }
  let respostasNovas = 0
  for (const r of respostas) {
    if (!idMaterial.has(r.item_id)) continue
    const x = await client.query(
      `insert into material_identificacoes (material_id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, nao_sei, por, em, escolhida, origem_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) on conflict (origem_id) do nothing`,
      [idMaterial.get(r.item_id), vazioParaNulo(r.nome), normalizarCodigo(r.codigo_sap), vazioParaNulo(r.onde_usa), r.quantidade ?? null, vazioParaNulo(r.unidade), vazioParaNulo(r.observacao), !!r.nao_sei, r.por, r.em, itens.find((i) => i.id === r.item_id)?.resposta_escolhida === r.id, `inventario-gmlc360:resposta:${r.id}`],
    )
    respostasNovas += x.rowCount
  }
  await client.query('commit')
  console.log(`\nGravado: ${novos} materiais novos, ${fotosNovas} fotos novas, ${respostasNovas} respostas novas.`)
} catch (erro) {
  await client.query('rollback').catch(() => {})
  throw erro
} finally {
  await client.end()
}
