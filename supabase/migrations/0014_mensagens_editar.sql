-- 0014_mensagens_editar.sql — permite alterar o texto de uma mensagem guardada.
-- A política de linhas (0013) já vale para toda a família; falta só a permissão de UPDATE.

grant update (texto) on public.mensagens to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 14 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
