-- =====================================================================
-- Controle de Trufas - importação automática do extrato (OFX do Inter)
-- Rode no SQL Editor do Supabase depois do 01 e do 02.
--
-- Regras:
--   * Linha do extrato que já tem lançamento no app (mesmo valor, data ±3 dias)
--     => liga as duas e marca o lançamento como conferido.
--   * Linha do extrato sem lançamento no app => lança sozinho:
--       entrada  -> recebimento (acha ou cria o cliente pelo nome do PIX)
--       saída    -> distribuição se for PIX para um sócio, senão gasto
--       depósito/saque em dinheiro -> transferência DINHEIRO <-> INTER
--   * Lançamento do app (conta INTER) dentro do período do extrato que não
--     aparece no arquivo => vira um questionamento (pendência).
-- =====================================================================

-- ---------- Ajustes nas tabelas ----------
alter table mensagens alter column autor_id drop not null;     -- mensagens do sistema
alter table socios add column if not exists nomes_pix text[] not null default '{}';

alter table extratos add column if not exists origem text not null default 'manual';
alter table extratos add column if not exists email_id text;
alter table extratos add column if not exists nome_arquivo text;
alter table extratos add column if not exists periodo_inicio date;
alter table extratos add column if not exists periodo_fim date;
alter table extratos add column if not exists saldo_app numeric(12,2);
alter table extratos add column if not exists resumo jsonb;
create unique index if not exists extratos_email_id on extratos(email_id) where email_id is not null;

alter table extrato_itens add column if not exists fitid text;
alter table extrato_itens add column if not exists nome text;
alter table extrato_itens add column if not exists criado boolean not null default false;

-- Os nomes completos dos sócios (socios.nomes_pix) são preenchidos pelo 02_importar_planilha.sql
-- ou em Configurações > Sócios no app.

-- ---------- Configurações ----------
create table if not exists config (chave text primary key, valor text not null);
insert into config values
  ('token_email', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  ('extrato_conta', 'INTER'),
  ('extrato_data_inicio', '2026-07-01')   -- linhas do extrato antes desta data são ignoradas
on conflict (chave) do nothing;
alter table config enable row level security;
drop policy if exists config_admin on config;
create policy config_admin on config for all to authenticated using (eh_admin()) with check (eh_admin());
grant select, insert, update on config to authenticated;

-- ---------- Questionamentos ----------
create table if not exists pendencias (
  id bigserial primary key,
  extrato_id bigint references extratos(id) on delete set null,
  tabela text not null check (tabela in ('recebimentos','gastos','distribuicoes','transferencias')),
  registro_id bigint not null,
  data date,
  valor numeric(12,2),
  descricao text,
  status text not null default 'aberta' check (status in ('aberta','resolvida','ignorada')),
  resolucao text,
  resolvido_por uuid references perfis(id),
  resolvido_em timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists pendencias_registro on pendencias(tabela, registro_id);
alter table pendencias enable row level security;
drop policy if exists membros_tudo on pendencias;
create policy membros_tudo on pendencias for all to authenticated using (eh_membro()) with check (eh_membro());
grant select, insert, update, delete on pendencias to authenticated;
grant usage, select on sequence pendencias_id_seq to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table pendencias; exception when others then null; end;
end $$;

-- ---------- Todos os lançamentos vistos pelo lado de cada conta ----------
create or replace view v_lancamentos_conta with (security_invoker = true) as
select 'recebimentos'::text as tabela, r.id, r.conta_id, r.data, r.valor::numeric as valor,
       coalesce(r.nome_pagador, c.nome, '') as nome, r.conferido
  from recebimentos r left join clientes c on c.id = r.cliente_id
union all
select 'gastos', g.id, g.conta_id, g.data, -g.total, g.local, g.conferido from gastos g
union all
select 'distribuicoes', d.id, d.conta_id, d.data, -d.valor, s.nome, d.conferido
  from distribuicoes d join socios s on s.id = d.socio_id where d.conta_id is not null
union all
select 'transferencias', t.id, t.conta_origem_id, t.data, -t.valor, 'TRANSFERENCIA', t.conferido from transferencias t
union all
select 'transferencias', t.id, t.conta_destino_id, t.data, t.valor, 'TRANSFERENCIA', t.conferido from transferencias t;

-- ---------- Funções auxiliares ----------
create or replace function norm_nome(t text) returns text
language sql stable set search_path = public, extensions as $$
  select trim(regexp_replace(upper(unaccent(coalesce(t, ''))), '[^A-Z ]+', ' ', 'g'))
$$;

create or replace function ofx_tag(bloco text, tag text) returns text
language sql immutable as $$
  select nullif(trim(substring(bloco from '(?i)<' || tag || '>\s*([^<\r\n]*)')), '')
$$;

-- 'Pix recebido: "Cp :00416968-MARIA DA SILVA"' -> 'MARIA DA SILVA'
create or replace function nome_da_descricao(d text) returns text
language plpgsql immutable as $$
declare s text := translate(coalesce(d, ''), '"“”', '');
        m text[];
begin
  m := regexp_match(s, 'cp\s*:?\s*\d+\s*-\s*(.+)$', 'i');
  if m is not null then return trim(m[1]); end if;
  s := regexp_replace(s, '^\s*(pix|ted|doc|transfer[eê]ncia)\s*(recebid[oa]|enviad[oa]|recebimento|envio)?\s*(de|para)?\s*[:-]?\s*', '', 'i');
  s := regexp_replace(s, '\d{3}\.?\d{3}\.?\d{3}-?\d{2}|\*+[0-9.*-]+\*+', '', 'g');
  return trim(both ' -:' from regexp_replace(s, '\s{2,}', ' ', 'g'));
end $$;

create or replace function achar_cliente(p_nome text) returns bigint
language sql stable set search_path = public, extensions as $$
  select id from (
    select c.id, greatest(
             similarity(norm_nome(c.nome), norm_nome(p_nome)),
             coalesce((select max(similarity(norm_nome(n), norm_nome(p_nome))) from unnest(c.nomes_pix) n), 0)) as nota
      from clientes c
     where coalesce(trim(p_nome), '') <> ''
  ) t
  where nota >= 0.6
  order by nota desc, id
  limit 1
$$;

create or replace function achar_socio(p_nome text) returns bigint
language sql stable set search_path = public, extensions as $$
  select id from (
    select s.id, greatest(
             similarity(norm_nome(s.nome), norm_nome(p_nome)),
             coalesce((select max(similarity(norm_nome(n), norm_nome(p_nome))) from unnest(s.nomes_pix) n), 0)) as nota
      from socios s
     where s.ativo and coalesce(trim(p_nome), '') <> ''
  ) t
  where nota >= 0.7
  order by nota desc, id
  limit 1
$$;

create or replace function brl(v numeric) returns text language sql immutable as $$
  select 'R$ ' || replace(replace(replace(to_char(coalesce(v, 0), 'FM999G999G990D00'), ',', '#'), '.', ','), '#', '.')
$$;

-- ---------- Processamento do OFX ----------
create or replace function processar_ofx(p_conteudo text, p_origem text, p_email_id text, p_nome_arquivo text, p_arquivo_path text default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_conta contas%rowtype;
  v_dinheiro bigint;
  v_corte date := coalesce((select valor from config where chave = 'extrato_data_inicio')::date, date '1900-01-01');
  v_inicio date; v_fim date; v_saldo numeric; v_dtsaldo date; v_saldo_app numeric;
  v_extrato bigint;
  b text; v_data date; v_valor numeric; v_memo text; v_name text; v_fitid text; v_desc text; v_nome text;
  v_chave text; v_seq int; v_item bigint; v_novo bigint; v_cli bigint; v_soc bigint;
  seqs jsonb := '{}';
  l record;
  n_lidos int := 0; n_antigos int := 0; n_novos int := 0; n_conc int := 0;
  n_receb int := 0; n_gastos int := 0; n_dist int := 0; n_transf int := 0; n_pend int := 0; n_resolv int := 0;
  v_resumo jsonb; v_msg text;
begin
  if p_email_id is not null and exists (select 1 from extratos where email_id = p_email_id) then
    return jsonb_build_object('ok', true, 'ja_processado', true);
  end if;
  select * into v_conta from contas where nome = coalesce((select valor from config where chave = 'extrato_conta'), 'INTER');
  if v_conta.id is null then raise exception 'Conta do extrato não encontrada (config extrato_conta).'; end if;
  select id into v_dinheiro from contas where tipo = 'dinheiro' and ativo order by id limit 1;
  if p_conteudo !~* '<STMTTRN>' then raise exception 'O arquivo não parece um OFX com lançamentos.'; end if;

  v_inicio := to_date(substring(p_conteudo from '(?i)<DTSTART>\s*(\d{8})'), 'YYYYMMDD');
  v_fim := to_date(substring(p_conteudo from '(?i)<DTEND>\s*(\d{8})'), 'YYYYMMDD');
  b := substring(p_conteudo from '(?i)<LEDGERBAL>.*$');
  v_saldo := replace(ofx_tag(b, 'BALAMT'), ',', '.')::numeric;
  v_dtsaldo := to_date(left(ofx_tag(b, 'DTASOF'), 8), 'YYYYMMDD');

  insert into extratos (conta_id, mes, origem, email_id, nome_arquivo, arquivo_path, periodo_inicio, periodo_fim, saldo_final)
  values (v_conta.id, date_trunc('month', coalesce(v_fim, current_date))::date, p_origem, p_email_id, p_nome_arquivo,
          p_arquivo_path, v_inicio, v_fim, v_saldo)
  returning id into v_extrato;

  for b in select x from unnest(regexp_split_to_array(p_conteudo, '<STMTTRN>', 'i')) with ordinality as u(x, n) where n > 1 order by n loop
    b := regexp_replace(b, '</STMTTRN>.*$', '', 'i');
    v_data := to_date(left(ofx_tag(b, 'DTPOSTED'), 8), 'YYYYMMDD');
    v_valor := round(replace(ofx_tag(b, 'TRNAMT'), ',', '.')::numeric, 2);
    continue when v_data is null or v_valor is null or v_valor = 0;
    n_lidos := n_lidos + 1;
    if v_data < v_corte then n_antigos := n_antigos + 1; continue; end if;

    v_memo := ofx_tag(b, 'MEMO'); v_name := ofx_tag(b, 'NAME'); v_fitid := ofx_tag(b, 'FITID');
    v_desc := coalesce(v_memo, v_name, ofx_tag(b, 'TRNTYPE'), '?');
    v_nome := nome_da_descricao(v_desc);
    if (v_nome = '' or v_nome ~* '^(pix|ted|doc|recebid|enviad)') and v_name is not null then v_nome := v_name; end if;

    -- identificador estável: mesmo dia + valor + descrição (+ nº da repetição no arquivo)
    v_chave := v_data || '|' || v_valor || '|' || upper(v_desc);
    v_seq := coalesce((seqs ->> v_chave)::int, 0) + 1;
    seqs := seqs || jsonb_build_object(v_chave, v_seq);

    insert into extrato_itens (extrato_id, data, descricao, valor, hash, fitid, nome)
    values (v_extrato, v_data, v_desc, v_valor, 'ofx:' || md5(v_chave || '|' || v_seq), v_fitid, nullif(v_nome, ''))
    on conflict (hash) do nothing
    returning id into v_item;
    continue when v_item is null;     -- já importado por um extrato anterior
    n_novos := n_novos + 1;

    -- 1) já existe no app?
    select x.tabela, x.id into l
      from v_lancamentos_conta x
     where x.conta_id = v_conta.id and abs(x.valor - v_valor) < 0.005 and abs(x.data - v_data) <= 3
       and not exists (select 1 from extrato_itens e where e.conciliado_tabela = x.tabela and e.conciliado_id = x.id)
     order by similarity(norm_nome(x.nome), norm_nome(v_nome)) desc, abs(x.data - v_data), x.id
     limit 1;
    if found then
      update extrato_itens set conciliado_tabela = l.tabela, conciliado_id = l.id where id = v_item;
      execute format('update %I set conferido = true where id = $1', l.tabela) using l.id;
      update pendencias set status = 'resolvida', resolucao = 'Encontrado no extrato', resolvido_em = now()
       where tabela = l.tabela and registro_id = l.id and status = 'aberta';
      n_conc := n_conc + 1;
      continue;
    end if;

    -- 2) não existe: lança automaticamente
    if v_dinheiro is not null and v_desc ~* '(dep[oó]sito|saque)' and v_desc !~* 'pix' then
      insert into transferencias (data, conta_origem_id, conta_destino_id, valor, conferido, obs, criado_por)
      values (v_data, case when v_valor > 0 then v_dinheiro else v_conta.id end,
              case when v_valor > 0 then v_conta.id else v_dinheiro end, abs(v_valor), true,
              'Lançado automaticamente pelo extrato: ' || v_desc, null)
      returning id into v_novo;
      update extrato_itens set conciliado_tabela = 'transferencias', conciliado_id = v_novo, criado = true where id = v_item;
      n_transf := n_transf + 1;
    elsif v_valor > 0 then
      v_cli := achar_cliente(v_nome);
      if v_cli is null and coalesce(v_nome, '') <> '' then
        insert into clientes (nome) values (upper(v_nome)) returning id into v_cli;
      end if;
      insert into recebimentos (data, cliente_id, nome_pagador, valor, forma, conta_id, abate_fiado, origem, conferido, obs, criado_por)
      values (v_data, v_cli, upper(nullif(v_nome, '')), v_valor, case when v_desc ~* 'pix' then 'pix' else 'outro' end,
              v_conta.id, true, 'extrato', true, 'Lançado automaticamente pelo extrato', null)
      returning id into v_novo;
      update extrato_itens set conciliado_tabela = 'recebimentos', conciliado_id = v_novo, criado = true where id = v_item;
      n_receb := n_receb + 1;
    else
      v_soc := achar_socio(v_nome);
      if v_soc is not null then
        insert into distribuicoes (data, socio_id, valor, conta_id, conferido, obs, criado_por)
        values (v_data, v_soc, -v_valor, v_conta.id, true, 'Lançado automaticamente pelo extrato', null)
        returning id into v_novo;
        update extrato_itens set conciliado_tabela = 'distribuicoes', conciliado_id = v_novo, criado = true where id = v_item;
        n_dist := n_dist + 1;
      else
        insert into gastos (data, local, descricao, total_bruto, desconto, total, conta_id, origem, conferido, obs, criado_por)
        values (v_data, upper(left(coalesce(nullif(v_nome, ''), v_desc), 80)), upper(left(v_desc, 200)), -v_valor, 0, -v_valor,
                v_conta.id, 'extrato', true, 'Lançado automaticamente pelo extrato', null)
        returning id into v_novo;
        update extrato_itens set conciliado_tabela = 'gastos', conciliado_id = v_novo, criado = true where id = v_item;
        n_gastos := n_gastos + 1;
      end if;
    end if;
  end loop;

  if n_lidos = 0 then   -- extrato sem movimentação (ou teste de conexão): não guarda nada
    delete from extratos where id = v_extrato;
    return jsonb_build_object('ok', true, 'vazio', true);
  end if;

  -- período coberto pelo arquivo
  v_inicio := greatest(coalesce(v_inicio, (select min(data) from extrato_itens where extrato_id = v_extrato)), v_corte);
  v_fim := coalesce(v_fim, (select max(data) from extrato_itens where extrato_id = v_extrato));

  -- 3) questionamentos antigos que se resolveram (lançamento apagado, mudou de conta ou foi encontrado)
  update pendencias p set status = 'resolvida', resolucao = 'Resolvido automaticamente', resolvido_em = now()
   where p.status = 'aberta'
     and not exists (select 1 from v_lancamentos_conta x
                      where x.tabela = p.tabela and x.id = p.registro_id and x.conta_id = v_conta.id
                        and not exists (select 1 from extrato_itens e where e.conciliado_tabela = x.tabela and e.conciliado_id = x.id));
  get diagnostics n_resolv = row_count;

  -- 4) lançamentos do app no período que não estão no extrato => questionamento
  --    (os 2 últimos dias ficam de fora: o banco pode ainda não ter registrado)
  if v_inicio is not null and v_fim is not null then
    insert into pendencias (extrato_id, tabela, registro_id, data, valor, descricao)
    select v_extrato, x.tabela, x.id, x.data, x.valor, x.nome
      from v_lancamentos_conta x
     where x.conta_id = v_conta.id and x.data between v_inicio and v_fim - 2
       and not exists (select 1 from extrato_itens e where e.conciliado_tabela = x.tabela and e.conciliado_id = x.id)
    on conflict (tabela, registro_id) do nothing;
    get diagnostics n_pend = row_count;
  end if;

  -- saldo do app na data do saldo do banco
  select v_conta.saldo_inicial + coalesce(sum(x.valor), 0) into v_saldo_app
    from v_lancamentos_conta x where x.conta_id = v_conta.id and x.data <= coalesce(v_dtsaldo, v_fim, current_date);

  v_resumo := jsonb_build_object(
    'ok', true, 'extrato_id', v_extrato, 'periodo_inicio', v_inicio, 'periodo_fim', v_fim,
    'linhas', n_lidos, 'antes_do_corte', n_antigos, 'novas', n_novos, 'ja_no_app', n_conc,
    'recebimentos_criados', n_receb, 'gastos_criados', n_gastos, 'distribuicoes_criadas', n_dist,
    'transferencias_criadas', n_transf, 'questionamentos', n_pend, 'questionamentos_resolvidos', n_resolv,
    'saldo_banco', v_saldo, 'saldo_app', v_saldo_app);
  update extratos set resumo = v_resumo, saldo_app = v_saldo_app, periodo_inicio = v_inicio, periodo_fim = v_fim where id = v_extrato;

  -- aviso no chat geral
  if n_novos > 0 or n_pend > 0 then
    v_msg := '🏦 Extrato ' || v_conta.nome || ' importado (' || coalesce(to_char(v_inicio, 'DD/MM'), '?') || ' a ' || coalesce(to_char(v_fim, 'DD/MM'), '?') || '): '
      || n_novos || ' lançamentos novos no banco, ' || n_conc || ' já estavam no app.';
    if n_receb + n_gastos + n_dist + n_transf > 0 then
      v_msg := v_msg || E'\nLançados automaticamente: ' || n_receb || ' recebimentos, ' || n_gastos || ' gastos, '
        || n_dist || ' distribuições, ' || n_transf || ' transferências.';
    end if;
    if n_pend > 0 then
      v_msg := v_msg || E'\n⚠️ ' || n_pend || ' lançamento(s) do app não aparecem no extrato. Veja em Pendências.';
    end if;
    if v_saldo is not null then
      v_msg := v_msg || E'\nSaldo no banco: ' || brl(v_saldo) || ' · no app: ' || brl(v_saldo_app)
        || case when abs(v_saldo - v_saldo_app) < 0.01 then ' ✅' else ' (diferença ' || brl(v_saldo - v_saldo_app) || ')' end;
    end if;
    insert into mensagens (conversa, autor_id, texto) values ('geral', null, v_msg);
  end if;

  return v_resumo;
end $$;

-- Chamada pelo robô do Gmail (Apps Script). Protegida por token.
create or replace function importar_extrato_email(p_token text, p_conteudo text, p_email_id text, p_nome_arquivo text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_token is null or p_token is distinct from (select valor from config where chave = 'token_email') then
    raise exception 'Token inválido';
  end if;
  return processar_ofx(p_conteudo, 'email', p_email_id, p_nome_arquivo, null);
end $$;

-- Chamada pelo app (botão "Enviar extrato"), só para usuários aprovados.
create or replace function importar_extrato_manual(p_conteudo text, p_nome_arquivo text, p_arquivo_path text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
begin
  if not eh_membro() then raise exception 'Sem permissão'; end if;
  return processar_ofx(p_conteudo, 'manual', null, p_nome_arquivo, p_arquivo_path);
end $$;

revoke all on function processar_ofx(text, text, text, text, text) from public;
revoke all on function importar_extrato_email(text, text, text, text) from public;
revoke all on function importar_extrato_manual(text, text, text) from public;
grant execute on function importar_extrato_email(text, text, text, text) to anon, authenticated;
grant execute on function importar_extrato_manual(text, text, text) to authenticated;
