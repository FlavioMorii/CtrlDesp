-- 0008_siglas.sql — sigla opcional (até 3 caracteres) em formas de pagamento, contas e grupos.
-- No lançamento, o usuário pode ver os botões pelo nome ou pela sigla.

alter table public.formas_pagamento add column sigla text
  check (sigla is null or char_length(trim(sigla)) between 1 and 3);
alter table public.contas add column sigla text
  check (sigla is null or char_length(trim(sigla)) between 1 and 3);
alter table public.grupos add column sigla text
  check (sigla is null or char_length(trim(sigla)) between 1 and 3);

-- Versão do banco (ver 0007).
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 8 $$;

notify pgrst, 'reload schema';
