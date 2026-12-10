-- =====================================================================
-- Controle de Trufas - esquema do banco (Supabase / Postgres)
-- Rode este arquivo inteiro no SQL Editor do Supabase (uma vez).
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------
-- Usuários do app (1 linha por login do Supabase Auth)
-- ---------------------------------------------------------------------
create table if not exists perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default '',
  email text,
  aprovado boolean not null default false,   -- só usuários aprovados enxergam os dados
  admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- O primeiro usuário cadastrado vira admin e aprovado automaticamente.
create or replace function trg_novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare primeiro boolean;
begin
  select not exists (select 1 from perfis) into primeiro;
  insert into perfis (id, nome, email, aprovado, admin)
  values (new.id, coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1)), new.email, primeiro, primeiro)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function trg_novo_usuario();

create or replace function eh_membro() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and aprovado);
$$;

create or replace function eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and aprovado and admin);
$$;

-- ---------------------------------------------------------------------
-- Sócios (quem recebe a distribuição). Pode ou não ter login.
-- ---------------------------------------------------------------------
create table if not exists socios (
  id bigserial primary key,
  nome text not null unique,
  percentual numeric(6,3) not null default 25,  -- % na distribuição
  usuario_id uuid references perfis(id) on delete set null,
  ativo boolean not null default true
);

-- ---------------------------------------------------------------------
-- Contas onde o dinheiro fica (Inter, Dinheiro...) e contas pessoais
-- de sócios (quando alguém paga um gasto do próprio bolso).
-- ---------------------------------------------------------------------
create table if not exists contas (
  id bigserial primary key,
  nome text not null unique,
  tipo text not null check (tipo in ('banco','dinheiro','socio')),
  socio_id bigint references socios(id),
  saldo_inicial numeric(12,2) not null default 0,
  titular text,             -- nome do titular (usado para saber se um PIX é entrada ou saída)
  ativo boolean not null default true
);

-- ---------------------------------------------------------------------
-- Clientes (quem compra fiado)
-- ---------------------------------------------------------------------
create table if not exists clientes (
  id bigserial primary key,
  nome text not null,
  apelido text,
  telefone text,
  nomes_pix text[] not null default '{}',   -- nomes que aparecem nos comprovantes/extrato
  obs text,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists clientes_nome_trgm on clientes using gin (nome extensions.gin_trgm_ops);

-- ---------------------------------------------------------------------
-- Vendas fiado (opcional: só lança se quiser controlar quanto cada um deve)
-- ---------------------------------------------------------------------
create table if not exists vendas (
  id bigserial primary key,
  data date not null default current_date,
  cliente_id bigint not null references clientes(id),
  quantidade integer,
  descricao text,
  valor numeric(12,2) not null check (valor > 0),
  socio_id bigint references socios(id),       -- quem vendeu (opcional)
  criado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists vendas_cliente on vendas(cliente_id);
create index if not exists vendas_data on vendas(data);

-- ---------------------------------------------------------------------
-- Comprovantes enviados (imagem/PDF) e o texto lido deles
-- ---------------------------------------------------------------------
create table if not exists comprovantes (
  id bigserial primary key,
  arquivo_path text not null,       -- caminho no Storage (bucket "comprovantes")
  texto text,                       -- texto extraído (PDF/OCR)
  id_transacao text unique,         -- ID E2E do PIX, evita lançar o mesmo comprovante 2x
  enviado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Extratos mensais importados e suas linhas
-- ---------------------------------------------------------------------
create table if not exists extratos (
  id bigserial primary key,
  conta_id bigint not null references contas(id),
  mes date not null,                -- primeiro dia do mês
  arquivo_path text,
  saldo_final numeric(12,2),
  importado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists extrato_itens (
  id bigserial primary key,
  extrato_id bigint not null references extratos(id) on delete cascade,
  data date not null,
  descricao text not null,
  valor numeric(12,2) not null,     -- positivo = entrada, negativo = saída
  hash text not null unique,        -- evita importar a mesma linha duas vezes
  -- conciliação: a qual lançamento do sistema esta linha corresponde
  conciliado_tabela text check (conciliado_tabela in ('recebimentos','gastos','distribuicoes','transferencias','ignorado')),
  conciliado_id bigint
);
create index if not exists extrato_itens_extrato on extrato_itens(extrato_id);

-- ---------------------------------------------------------------------
-- Recebimentos (entradas): PIX ou dinheiro
-- ---------------------------------------------------------------------
create table if not exists recebimentos (
  id bigserial primary key,
  data date not null default current_date,
  cliente_id bigint references clientes(id),
  nome_pagador text,                -- nome como veio no comprovante/planilha
  valor numeric(12,2) not null check (valor > 0),
  forma text not null default 'pix' check (forma in ('pix','dinheiro','outro')),
  conta_id bigint not null references contas(id),
  abate_fiado boolean not null default true,   -- false = não abate do saldo devedor (ex.: histórico importado)
  origem text not null default 'manual' check (origem in ('manual','comprovante','planilha','extrato')),
  comprovante_id bigint references comprovantes(id),
  conferido boolean not null default false,    -- conferido com o extrato
  obs text,
  criado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists recebimentos_data on recebimentos(data);
create index if not exists recebimentos_cliente on recebimentos(cliente_id);

-- ---------------------------------------------------------------------
-- Gastos (saídas)
-- ---------------------------------------------------------------------
create table if not exists gastos (
  id bigserial primary key,
  data date not null default current_date,
  local text not null,
  descricao text,
  total_bruto numeric(12,2),
  desconto numeric(12,2) not null default 0,
  total numeric(12,2) not null check (total >= 0),
  conta_id bigint not null references contas(id),
  origem text not null default 'manual' check (origem in ('manual','comprovante','planilha','extrato')),
  comprovante_id bigint references comprovantes(id),
  conferido boolean not null default false,
  obs text,
  criado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists gastos_data on gastos(data);

-- ---------------------------------------------------------------------
-- Transferências entre contas (ex.: depositar o dinheiro no Inter)
-- ---------------------------------------------------------------------
create table if not exists transferencias (
  id bigserial primary key,
  data date not null default current_date,
  conta_origem_id bigint not null references contas(id),
  conta_destino_id bigint not null references contas(id),
  valor numeric(12,2) not null check (valor > 0),
  conferido boolean not null default false,
  obs text,
  criado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (conta_origem_id <> conta_destino_id)
);

-- ---------------------------------------------------------------------
-- Distribuições aos sócios.
--   valor > 0 : sócio recebeu (sai da conta informada)
--   valor < 0 : sócio colocou dinheiro / pagou gasto do bolso (crédito)
--   conta_id nulo = "CAPITAL" (não mexe em saldo de conta)
-- ---------------------------------------------------------------------
create table if not exists distribuicoes (
  id bigserial primary key,
  data date not null default current_date,
  socio_id bigint not null references socios(id),
  valor numeric(12,2) not null check (valor <> 0),
  conta_id bigint references contas(id),
  gasto_id bigint references gastos(id) on delete cascade,  -- aporte gerado por gasto pago do bolso
  fechamento text,                  -- 'AAAA-MM' do fechamento que gerou
  conferido boolean not null default false,
  obs text,
  criado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Chat
--   conversa = 'geral' ou 'dm:<uuid menor>:<uuid maior>'
-- ---------------------------------------------------------------------
create table if not exists mensagens (
  id bigserial primary key,
  conversa text not null default 'geral',
  autor_id uuid not null references perfis(id) default auth.uid(),
  texto text,
  anexo_path text,
  created_at timestamptz not null default now()
);
create index if not exists mensagens_conversa on mensagens(conversa, created_at);

create table if not exists leituras (
  usuario_id uuid not null references perfis(id) on delete cascade,
  conversa text not null,
  lido_em timestamptz not null default now(),
  primary key (usuario_id, conversa)
);

-- =====================================================================
-- VIEWS (cálculos que antes eram fórmulas da planilha)
-- =====================================================================

-- Saldo de cada conta (igual ao "Valores em Conta" do Resumo)
create or replace view v_saldo_contas with (security_invoker = true) as
select c.id, c.nome, c.tipo, c.saldo_inicial,
  c.saldo_inicial
  + coalesce((select sum(valor) from recebimentos r where r.conta_id = c.id), 0)
  - coalesce((select sum(total) from gastos g where g.conta_id = c.id), 0)
  - coalesce((select sum(valor) from distribuicoes d where d.conta_id = c.id), 0)
  - coalesce((select sum(valor) from transferencias t where t.conta_origem_id = c.id), 0)
  + coalesce((select sum(valor) from transferencias t where t.conta_destino_id = c.id), 0)
  as saldo
from contas c where c.ativo;

-- Quanto cada sócio já recebeu no total (igual ao "Recebedor" do Resumo)
create or replace view v_saldo_socios with (security_invoker = true) as
select s.id, s.nome, s.percentual,
  coalesce(sum(d.valor), 0) as total_recebido,
  coalesce(sum(d.valor) filter (where d.valor > 0), 0) as retiradas,
  coalesce(-sum(d.valor) filter (where d.valor < 0), 0) as aportes
from socios s left join distribuicoes d on d.socio_id = s.id
where s.ativo
group by s.id;

-- Quanto cada cliente deve (fiado)
create or replace view v_saldo_clientes with (security_invoker = true) as
select c.id, c.nome, c.apelido, c.telefone, c.ativo,
  coalesce(v.total, 0) as total_vendido,
  coalesce(r.total, 0) as total_pago,
  coalesce(v.total, 0) - coalesce(r.total, 0) as saldo_devedor,
  greatest(v.ultima, r.ultima) as ultima_movimentacao
from clientes c
left join (select cliente_id, sum(valor) total, max(data) ultima from vendas group by cliente_id) v on v.cliente_id = c.id
left join (select cliente_id, sum(valor) total, max(data) ultima from recebimentos where abate_fiado group by cliente_id) r on r.cliente_id = c.id;

-- Resumo mensal (igual à aba Dashboard)
create or replace view v_resumo_mensal with (security_invoker = true) as
with meses as (
  select date_trunc('month', data)::date mes from recebimentos
  union select date_trunc('month', data)::date from gastos
  union select date_trunc('month', data)::date from vendas
  union select date_trunc('month', data)::date from distribuicoes
)
select m.mes,
  coalesce((select sum(valor) from recebimentos r where date_trunc('month', r.data) = m.mes), 0) as recebidos,
  coalesce((select sum(total) from gastos g where date_trunc('month', g.data) = m.mes), 0) as gastos,
  coalesce((select sum(valor) from vendas v where date_trunc('month', v.data) = m.mes), 0) as vendido,
  coalesce((select sum(quantidade) from vendas v where date_trunc('month', v.data) = m.mes), 0) as qtd_vendida,
  coalesce((select sum(valor) from distribuicoes d where d.valor > 0 and date_trunc('month', d.data) = m.mes), 0) as distribuido
from meses m;

-- =====================================================================
-- SEGURANÇA (RLS): só usuários aprovados acessam os dados
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['socios','contas','clientes','vendas','comprovantes','extratos','extrato_itens',
                           'recebimentos','gastos','transferencias','distribuicoes','mensagens','leituras']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists membros_tudo on %I', t);
    execute format('create policy membros_tudo on %I for all to authenticated using (eh_membro()) with check (eh_membro())', t);
  end loop;
end $$;

-- Mensagens: só o autor pode editar/apagar a própria
drop policy if exists membros_tudo on mensagens;
create policy msg_ler on mensagens for select to authenticated using (
  eh_membro() and (conversa = 'geral' or conversa like '%' || auth.uid()::text || '%'));
create policy msg_enviar on mensagens for insert to authenticated with check (eh_membro() and autor_id = auth.uid());
create policy msg_apagar on mensagens for delete to authenticated using (autor_id = auth.uid());

drop policy if exists leituras_proprias on leituras;
drop policy if exists membros_tudo on leituras;
create policy leituras_proprias on leituras for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());

alter table perfis enable row level security;
drop policy if exists perfis_ler on perfis;
drop policy if exists perfis_editar_proprio on perfis;
drop policy if exists perfis_admin on perfis;
create policy perfis_ler on perfis for select to authenticated using (id = auth.uid() or eh_membro());
create policy perfis_editar_proprio on perfis for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid() and aprovado = (select aprovado from perfis where id = auth.uid())
                                       and admin = (select admin from perfis where id = auth.uid()));
create policy perfis_admin on perfis for update to authenticated using (eh_admin()) with check (eh_admin());

-- Permissões da API (o RLS acima continua decidindo quem vê o quê)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- Realtime para o chat e para atualizar as telas
do $$ begin
  begin alter publication supabase_realtime add table mensagens; exception when others then null; end;
  begin alter publication supabase_realtime add table recebimentos; exception when others then null; end;
  begin alter publication supabase_realtime add table gastos; exception when others then null; end;
  begin alter publication supabase_realtime add table leituras; exception when others then null; end;
end $$;

-- =====================================================================
-- STORAGE: bucket privado para comprovantes, extratos e anexos do chat
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('comprovantes', 'comprovantes', false)
on conflict (id) do nothing;

drop policy if exists comprovantes_membros on storage.objects;
create policy comprovantes_membros on storage.objects for all to authenticated
  using (bucket_id = 'comprovantes' and public.eh_membro())
  with check (bucket_id = 'comprovantes' and public.eh_membro());

-- =====================================================================
-- Contas básicas
-- =====================================================================
-- Sócios, contas pessoais e saldos iniciais vêm do 02_importar_planilha.sql
-- (ou cadastre em Configurações no app).
insert into contas (nome, tipo, saldo_inicial) values
  ('INTER', 'banco', 0),
  ('DINHEIRO', 'dinheiro', 0)
on conflict (nome) do nothing;
