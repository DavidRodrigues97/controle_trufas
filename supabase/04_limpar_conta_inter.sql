-- =====================================================================
-- Controle de Trufas - limpar os lançamentos da conta do banco (INTER)
-- para importar os extratos de novo.
--
-- APAGA:
--   * recebimentos, gastos e distribuições da conta INTER
--   * transferências da INTER que NÃO envolvem o DINHEIRO
--   * todos os extratos importados, suas linhas e as pendências
--   * os avisos automáticos de extrato no chat
-- MANTÉM:
--   * tudo do DINHEIRO (inclusive depósitos/saques DINHEIRO <-> INTER,
--     que serão reconhecidos quando o extrato for importado de novo)
--   * distribuições CAPITAL / gastos pagos do bolso, clientes, sócios, vendas
--   * saldo inicial da INTER (conferir com o banco antes de reimportar)
--
-- Rode no SQL Editor do Supabase. Primeiro rode só o bloco "PRÉVIA" para
-- conferir o que será apagado; depois rode o bloco "LIMPEZA".
-- =====================================================================

-- ------------------------------ PRÉVIA ------------------------------
with inter as (select id from contas where nome = 'INTER'),
     din   as (select id from contas where tipo = 'dinheiro')
select 'recebimentos' as tabela, count(*), coalesce(sum(valor), 0) as total
  from recebimentos where conta_id in (select id from inter)
union all
select 'gastos', count(*), coalesce(sum(total), 0)
  from gastos where conta_id in (select id from inter)
union all
select 'distribuicoes', count(*), coalesce(sum(valor), 0)
  from distribuicoes where conta_id in (select id from inter)
union all
select 'transferencias (sem DINHEIRO)', count(*), coalesce(sum(valor), 0)
  from transferencias
 where (conta_origem_id in (select id from inter) or conta_destino_id in (select id from inter))
   and conta_origem_id not in (select id from din) and conta_destino_id not in (select id from din)
union all
select 'extratos', count(*), null from extratos
union all
select 'pendencias', count(*), null from pendencias;


-- ------------------------------ LIMPEZA -----------------------------
begin;

create temp table _inter on commit drop as select id from contas where nome = 'INTER';
create temp table _din   on commit drop as select id from contas where tipo = 'dinheiro';

-- linhas de extrato e pendências primeiro (apontam para os lançamentos)
delete from pendencias;
delete from extrato_itens;
delete from extratos;

-- aporte ligado a gasto pago do bolso só é apagado se o gasto for da INTER (cascade)
delete from distribuicoes where conta_id in (select id from _inter);
delete from gastos        where conta_id in (select id from _inter);
delete from recebimentos  where conta_id in (select id from _inter);
delete from transferencias
 where (conta_origem_id in (select id from _inter) or conta_destino_id in (select id from _inter))
   and conta_origem_id not in (select id from _din) and conta_destino_id not in (select id from _din);

-- conferência dos depósitos/saques mantidos volta a "não conferido"
update transferencias set conferido = false
 where conta_origem_id in (select id from _inter) or conta_destino_id in (select id from _inter);

-- avisos automáticos de extrato no chat
delete from mensagens where autor_id is null and texto like '🏦 Extrato%';

-- (clientes são mantidos: na reimportação o extrato os reconhece pelo nome)

commit;

-- Saldos depois da limpeza (INTER = saldo inicial +/- depósitos e saques do DINHEIRO)
select nome, saldo from v_saldo_contas where tipo <> 'socio';
select nome, total_recebido from v_saldo_socios;
