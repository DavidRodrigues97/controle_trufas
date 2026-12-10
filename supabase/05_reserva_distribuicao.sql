-- =====================================================================
-- Controle de Trufas - % de segurança da distribuição
-- Valor a distribuir no fechamento = lucro do mês - este % (fica no caixa).
-- Só admin altera; todos os membros aprovados podem ler.
-- =====================================================================
insert into config (chave, valor) values ('reserva_percentual', '15')
on conflict (chave) do nothing;

drop policy if exists config_ler_membros on config;
create policy config_ler_membros on config for select to authenticated
  using (eh_membro() and chave in ('reserva_percentual'));
