import 'server-only'
import { query, queryOne } from '@/lib/db'

/**
 * Catálogo único de materiais (oficina, inventário e quartinho). A chave de reconhecimento é o código SAP:
 * material que chega com código já cadastrado vem com foto, nome e onde usa; sem código (ou código novo)
 * fica 'pendente' e passa pela fila de identificação, com várias respostas e uma escolhida pelo administrador.
 * Este SQL é o mesmo do fim de db/schema.sql (mantenha os dois iguais).
 */
export const SCHEMA_MATERIAIS = `
create table if not exists materiais (
  id serial primary key,
  codigo_sap text,
  nome text,
  unidade text,
  onde_usa text,
  area text not null default 'inventario' check (area in ('oficina', 'inventario', 'quartinho', 'sobressalentes', 'jato')),
  status text not null default 'pendente' check (status in ('pendente', 'respondido', 'confirmado')),
  nao_sei boolean not null default false,
  quantidade_contada numeric,
  estoque_minimo numeric,
  estoque_maximo numeric,
  observacao text,
  lote text,
  numero_no_lote int,
  -- Caminho da foto no sistema de origem (Inventário GMLC 360), até o app baixar a foto.
  foto_origem text,
  -- Consumo (quartinho): código de barras que o leitor bipa e saldo contado no app. Inativo some da lista.
  codigo_barras text unique,
  saldo numeric not null default 0,
  ativo boolean not null default true,
  -- Saldo no SAP (utilização livre) da última importação do relatório do SAP, para comparar com a contagem.
  saldo_sap numeric,
  saldo_sap_em timestamptz,
  -- Auto declaração (modelo "Base GGMA"): o que a gerência faz com o material que está com ela.
  gerencia text,
  tipo_material text check (tipo_material in ('consumo', 'sobressalente')),
  definicao text check (definicao in ('aplicar', 'devolver')),
  data_aplicacao date,
  ordem_manutencao text,
  tipo_evento text,
  motivo_devolucao text,
  -- Onde fica no almoxarifado da oficina (prateleira, ex.: A8 ou "A8, A10").
  localizacao text,
  origem_id text unique,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists materiais_codigo_idx on materiais (codigo_sap);
create index if not exists materiais_status_idx on materiais (status);
create table if not exists material_fotos (
  id serial primary key,
  material_id int not null references materiais (id) on delete cascade,
  tipo text not null default 'image/jpeg',
  dados bytea not null,
  principal boolean not null default true,
  origem_caminho text unique,
  criado_em timestamptz not null default now()
);
create index if not exists material_fotos_material_idx on material_fotos (material_id);
create table if not exists material_identificacoes (
  id serial primary key,
  material_id int not null references materiais (id) on delete cascade,
  nome text,
  codigo_sap text,
  onde_usa text,
  quantidade numeric,
  unidade text,
  observacao text,
  nao_sei boolean not null default false,
  por text not null,
  em timestamptz not null default now(),
  escolhida boolean not null default false,
  origem_id text unique
);
create index if not exists material_identificacoes_material_idx on material_identificacoes (material_id);
create table if not exists material_movimentos (
  id serial primary key,
  material_id int not null references materiais (id) on delete cascade,
  delta numeric not null,
  saldo numeric not null,
  tipo text not null check (tipo in ('baixa', 'reposicao', 'ajuste')),
  por text not null,
  em timestamptz not null default now(),
  desfeito boolean not null default false,
  -- Quem pegou ou trouxe o material no balcão (pode não ser quem está logado registrando).
  matricula text,
  pessoa text,
  gerencia text,
  -- Itens bipados juntos numa mesma retirada/reposição.
  lote text
);
create index if not exists material_movimentos_material_idx on material_movimentos (material_id, em desc);
create index if not exists material_movimentos_em_idx on material_movimentos (em desc);
-- Foto mais recente do estoque no SAP (relatório importado no app), por código de material.
create table if not exists sap_estoque (
  codigo text primary key,
  descricao text,
  unidade text,
  quantidade numeric not null,
  -- Preço médio do SAP (ZMR37) e valor do saldo (quantidade × preço, ou a coluna de valor do relatório).
  preco_medio numeric,
  valor numeric,
  depositos text,
  importado_em timestamptz not null default now(),
  importado_por text,
  arquivo text
);
-- Reservas do SAP trazidas pelo robô (MB24). O texto da reserva leva o número do pedido do app (SOL-0001).
create table if not exists sap_reservas (
  reserva text not null,
  item int not null default 0,
  codigo text,
  descricao text,
  quantidade numeric,
  quantidade_retirada numeric,
  unidade text,
  data_necessidade date,
  texto text,
  recebedor text,
  ordem text,
  centro_custo text,
  eliminado boolean not null default false,
  baixado boolean not null default false,
  solicitacao int,
  atualizado_em timestamptz not null default now(),
  primary key (reserva, item)
);
create index if not exists sap_reservas_solicitacao_idx on sap_reservas (solicitacao);
-- Pedidos de material feitos no app (SOL-0001): a Érica cria a reserva no SAP com esse número no texto.
create table if not exists solicitacoes (
  id serial primary key,
  usuario_id int,
  solicitante text not null,
  destino text,
  observacao text,
  status text not null default 'aberta' check (status in ('aberta', 'reservada', 'retirada', 'cancelada')),
  reserva text,
  motivo_cancelamento text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists solicitacoes_status_idx on solicitacoes (status, criado_em desc);
create table if not exists solicitacao_itens (
  id serial primary key,
  solicitacao_id int not null references solicitacoes (id) on delete cascade,
  material_id int references materiais (id) on delete set null,
  codigo_sap text,
  descricao text not null,
  quantidade numeric not null,
  unidade text
);
create index if not exists solicitacao_itens_solicitacao_idx on solicitacao_itens (solicitacao_id);
`

let pronto: Promise<void> | null = null
/** Cria as tabelas do catálogo na primeira vez (uma vez por processo). */
export function garantirMateriais() {
  pronto ??= (async () => {
    const [{ existe }] = await query<{ existe: boolean }>("select to_regclass('public.material_identificacoes') is not null as existe")
    if (!existe) await query(SCHEMA_MATERIAIS)
    // Bancos criados antes destas colunas/tabelas existirem
    await query(`alter table materiais add column if not exists foto_origem text;
      alter table materiais add column if not exists codigo_barras text unique;
      alter table materiais add column if not exists saldo numeric not null default 0;
      alter table materiais add column if not exists ativo boolean not null default true;
      alter table materiais add column if not exists saldo_sap numeric;
      alter table materiais add column if not exists saldo_sap_em timestamptz;
      alter table materiais add column if not exists gerencia text;
      alter table materiais add column if not exists tipo_material text check (tipo_material in ('consumo', 'sobressalente'));
      alter table materiais add column if not exists definicao text check (definicao in ('aplicar', 'devolver'));
      alter table materiais add column if not exists data_aplicacao date;
      alter table materiais add column if not exists ordem_manutencao text;
      alter table materiais add column if not exists tipo_evento text;
      alter table materiais add column if not exists motivo_devolucao text;
      alter table materiais add column if not exists localizacao text;
      do $$ begin
        if exists (select 1 from pg_constraint where conname = 'materiais_area_check' and pg_get_constraintdef(oid) not like '%jato%') then
          alter table materiais drop constraint materiais_area_check;
          alter table materiais add constraint materiais_area_check check (area in ('oficina', 'inventario', 'quartinho', 'sobressalentes', 'jato'));
        end if;
      end $$;
      ${SCHEMA_MATERIAIS.slice(SCHEMA_MATERIAIS.indexOf('create table if not exists sap_estoque'), SCHEMA_MATERIAIS.indexOf('create table if not exists sap_reservas'))}
      alter table sap_estoque add column if not exists preco_medio numeric;
      alter table sap_estoque add column if not exists valor numeric;
      ${SCHEMA_MATERIAIS.slice(SCHEMA_MATERIAIS.indexOf('create table if not exists material_movimentos'))}
      alter table material_movimentos add column if not exists matricula text;
      alter table material_movimentos add column if not exists pessoa text;
      alter table material_movimentos add column if not exists gerencia text;
      alter table material_movimentos add column if not exists lote text;
      create index if not exists material_movimentos_em_idx on material_movimentos (em desc);`)
  })().catch((erro) => {
    pronto = null
    throw erro
  })
  return pronto
}

/** Código SAP como o app guarda: sem espaços e, se for só número, sem zeros à esquerda. */
export function normalizarCodigo(codigo: string | null | undefined) {
  const c = (codigo ?? '').trim()
  if (!c) return null
  return /^\d+$/.test(c) ? c.replace(/^0+(?=\d)/, '') : c
}

export const STATUS_MATERIAL = {
  pendente: 'Falta identificar',
  respondido: 'Respondido, falta confirmar',
  confirmado: 'Identificado',
} as const
export type StatusMaterial = keyof typeof STATUS_MATERIAL
// quartinho = consumo de limpeza e escritório (bipe, saldo, lista de compras); sobressalentes = quarto de sobressalentes (catálogo normal).
export const AREAS_MATERIAL = {
  oficina: 'Oficina',
  inventario: 'Inventário GMLC',
  sobressalentes: 'Quarto de sobressalentes',
  quartinho: 'Consumo: quartinho (limpeza e escritório)',
  jato: 'Consumo: material do jato',
} as const
export type AreaMaterial = keyof typeof AREAS_MATERIAL

export type OrdemMateriais = 'nome' | 'local' | 'fila'

// Prateleira em ordem natural (A2 antes de A10); sem prateleira vai para o fim.
const ORDEM_SQL: Record<OrdemMateriais, string> = {
  nome: 'm.nome nulls last, m.codigo_sap nulls last, m.id',
  local:
    "m.localizacao is null, substring(m.localizacao from '^[^0-9]*'), substring(m.localizacao from '[0-9]+')::int nulls last, m.localizacao, m.nome nulls last, m.id",
  fila: "(m.status = 'confirmado'), m.numero_no_lote nulls last, m.id",
}

export type FiltroMateriais = { busca?: string; status?: string; area?: string; falta?: string; pagina?: number; porPagina?: number; ordem?: OrdemMateriais }
export type LinhaMaterial = {
  id: number
  codigo_sap: string | null
  nome: string | null
  unidade: string | null
  area: AreaMaterial
  status: StatusMaterial
  nao_sei: boolean
  quantidade_contada: string | null
  localizacao: string | null
  saldo_sap: string | null
  onde_usa: string | null
  foto_id: number | null
  n_respostas: number
  divergente: boolean
  codigo_repetido: boolean
}

const POR_PAGINA = 24

export async function listarMateriais({ busca, status, area, falta, pagina = 1, porPagina = POR_PAGINA, ordem = 'fila' }: FiltroMateriais) {
  await garantirMateriais()
  const params: unknown[] = []
  const where: string[] = ['m.ativo']
  if (status && status in STATUS_MATERIAL) {
    params.push(status)
    where.push(`m.status = $${params.length}`)
  }
  if (area && area in AREAS_MATERIAL) {
    params.push(area)
    where.push(`m.area = $${params.length}`)
  } else where.push(`m.area not in ('quartinho', 'jato')`) // consumo (quartinho e jato) tem tela própria
  // falta=foto: sem nenhuma foto; falta=codigo: contado mas ainda sem código SAP.
  if (falta === 'foto') where.push('not exists (select 1 from material_fotos f where f.material_id = m.id)')
  if (falta === 'codigo') where.push('m.codigo_sap is null and m.quantidade_contada is not null')
  const termo = busca?.trim()
  if (termo) {
    params.push(`%${termo}%`)
    const i = params.length
    where.push(`(m.nome ilike $${i} or m.codigo_sap ilike $${i} or m.onde_usa ilike $${i} or m.observacao ilike $${i} or m.localizacao ilike $${i})`)
  }
  const sqlWhere = where.length ? `where ${where.join(' and ')}` : ''
  const [linhas, total, contagem, resumo] = await Promise.all([
    query<LinhaMaterial>(
      `select m.id, m.codigo_sap, m.nome, m.unidade, m.area, m.status, m.nao_sei, m.quantidade_contada, m.localizacao, m.saldo_sap, m.onde_usa,
              (select f.id from material_fotos f where f.material_id = m.id order by f.principal desc, f.id limit 1) as foto_id,
              (select count(*)::int from material_identificacoes i where i.material_id = m.id) as n_respostas,
              (select count(distinct lower(i.codigo_sap)) > 1 from material_identificacoes i
                where i.material_id = m.id and coalesce(i.codigo_sap, '') <> '') as divergente,
              (m.codigo_sap is not null and exists (select 1 from materiais o where o.codigo_sap = m.codigo_sap and o.id <> m.id)) as codigo_repetido
         from materiais m ${sqlWhere}
        order by ${ORDEM_SQL[ordem] ?? ORDEM_SQL.fila}
        limit ${porPagina} offset ${(Math.max(1, pagina) - 1) * porPagina}`,
      params,
    ),
    queryOne<{ total: number }>(`select count(*)::int as total from materiais m ${sqlWhere}`, params),
    query<{ status: StatusMaterial; n: number }>(
      "select status, count(*)::int as n from materiais where ativo and area not in ('quartinho', 'jato') group by 1",
    ),
    queryOne<{ sem_codigo: number; sem_foto: number; total: number }>(
      `select count(*)::int as total, count(*) filter (where codigo_sap is null and quantidade_contada is not null)::int as sem_codigo,
              count(*) filter (where not exists (select 1 from material_fotos f where f.material_id = m.id))::int as sem_foto
         from materiais m where ativo and area not in ('quartinho', 'jato')`,
    ),
  ])
  return {
    linhas,
    total: total?.total ?? 0,
    porPagina,
    resumo: { total: resumo?.total ?? 0, semCodigo: resumo?.sem_codigo ?? 0, semFoto: resumo?.sem_foto ?? 0 },
    contagem: Object.fromEntries(contagem.map((c) => [c.status, c.n])) as Partial<Record<StatusMaterial, number>>,
  }
}

export type DetalheMaterial = {
  id: number
  codigo_sap: string | null
  nome: string | null
  unidade: string | null
  onde_usa: string | null
  area: AreaMaterial
  status: StatusMaterial
  nao_sei: boolean
  quantidade_contada: string | null
  estoque_minimo: string | null
  estoque_maximo: string | null
  observacao: string | null
  lote: string | null
  numero_no_lote: number | null
  saldo_sap: string | null
  saldo_sap_em: string | null
  localizacao: string | null
  criado_em: string
}
export type Identificacao = {
  id: number
  nome: string | null
  codigo_sap: string | null
  onde_usa: string | null
  quantidade: string | null
  unidade: string | null
  observacao: string | null
  nao_sei: boolean
  por: string
  em: string
  escolhida: boolean
}

export async function detalheMaterial(id: number) {
  await garantirMateriais()
  const material = await queryOne<DetalheMaterial>(
    `select id, codigo_sap, nome, unidade, onde_usa, area, status, nao_sei, quantidade_contada, estoque_minimo, estoque_maximo,
            observacao, lote, numero_no_lote, saldo_sap, saldo_sap_em, localizacao, criado_em from materiais where id = $1`,
    [id],
  )
  if (!material) return null
  const [fotos, identificacoes, mesmoCodigo] = await Promise.all([
    query<{ id: number; principal: boolean }>('select id, principal from material_fotos where material_id = $1 order by principal desc, id', [id]),
    query<Identificacao>(
      `select id, nome, codigo_sap, onde_usa, quantidade, unidade, observacao, nao_sei, por, em, escolhida
         from material_identificacoes where material_id = $1 order by em`,
      [id],
    ),
    material.codigo_sap
      ? query<{ id: number; nome: string | null }>('select id, nome from materiais where codigo_sap = $1 and id <> $2 order by id', [material.codigo_sap, id])
      : Promise.resolve([] as Array<{ id: number; nome: string | null }>),
  ])
  return { material, fotos, identificacoes, mesmoCodigo }
}

export async function fotoMaterial(id: number) {
  await garantirMateriais()
  return queryOne<{ tipo: string; dados: Buffer }>('select tipo, dados from material_fotos where id = $1', [id])
}

// Fotos do Inventário GMLC 360 ficam num bucket público do Supabase: o servidor do app baixa e guarda no Neon.
const FOTOS_INVENTARIO = process.env.INVENTARIO_FOTOS_URL ?? 'https://wiujtvcmikrwnsxkpztv.supabase.co/storage/v1/object/public/inv-fotos/'
const FALTA_FOTO = `from materiais m where m.foto_origem is not null
  and not exists (select 1 from material_fotos f where f.origem_caminho = m.foto_origem)`

export async function fotosPendentes() {
  await garantirMateriais()
  const r = await queryOne<{ n: number }>(`select count(*)::int as n ${FALTA_FOTO}`)
  return r?.n ?? 0
}

/** Baixa um lote de fotos pendentes (cabe no tempo de uma requisição). Devolve quantas baixou, quantas faltam e os erros. */
export async function baixarFotosPendentes(limite = 40) {
  await garantirMateriais()
  const lote = await query<{ id: number; foto_origem: string }>(`select m.id, m.foto_origem ${FALTA_FOTO} order by m.id limit ${limite}`)
  const erros: string[] = []
  let baixadas = 0
  const fila = [...lote]
  async function trabalhar() {
    for (let m = fila.shift(); m; m = fila.shift()) {
      try {
        const r = await fetch(FOTOS_INVENTARIO + m.foto_origem.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' })
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const tipo = r.headers.get('content-type') ?? 'image/jpeg'
        if (!tipo.startsWith('image/')) throw new Error(`não é imagem (${tipo})`)
        const dados = Buffer.from(await r.arrayBuffer())
        await query(
          `insert into material_fotos (material_id, tipo, dados, principal, origem_caminho) values ($1, $2, $3, true, $4) on conflict (origem_caminho) do nothing`,
          [m.id, tipo, dados, m.foto_origem],
        )
        baixadas++
      } catch (erro) {
        erros.push(`material ${m.id}: ${erro instanceof Error ? erro.message : String(erro)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, trabalhar))
  return { baixadas, faltam: await fotosPendentes(), erros }
}
