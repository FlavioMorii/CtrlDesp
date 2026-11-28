-- 0013_mensagens.sql — últimos 4 dígitos do cartão e mensagens guardadas para lançar depois.
--
-- • contas.ultimos_digitos: 4 dígitos do cartão (ajuda a identificar o cartão na mensagem).
-- • mensagens: textos de SMS/WhatsApp guardados por qualquer pessoa da família; qualquer um
--   da família pode transformar a mensagem em lançamento e depois excluí-la.

alter table public.contas
  add column ultimos_digitos text check (ultimos_digitos is null or ultimos_digitos ~ '^[0-9]{4}$');

create table public.mensagens (
  id         uuid primary key default gen_random_uuid(),
  familia_id uuid not null default public.minha_familia() references public.familias (id),
  texto      text not null check (length(trim(texto)) > 0 and length(texto) <= 4000),
  criado_por uuid not null default auth.uid() references public.perfis (id),
  criado_em  timestamptz not null default now()
);

create index mensagens_familia_idx on public.mensagens (familia_id, criado_em);

alter table public.mensagens enable row level security;

create policy mensagens_familia on public.mensagens for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, delete on public.mensagens to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 13 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
