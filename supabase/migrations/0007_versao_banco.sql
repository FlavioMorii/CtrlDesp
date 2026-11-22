-- 0007_versao_banco.sql — informa ao app qual é a versão do banco.
--
-- O app compara este número com o que ele espera (src/lib/versaoBanco.ts) e, se faltar
-- alguma migration, mostra um aviso claro dizendo qual arquivo rodar.
--
-- IMPORTANTE: toda migration nova deve terminar recriando esta função com o seu número
-- (ex.: a 0008 faz `select 8`) e atualizar VERSAO_BANCO_ESPERADA no app.

create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 7 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

-- Pede ao Supabase para recarregar o cache da API (evita erros "schema cache").
notify pgrst, 'reload schema';
