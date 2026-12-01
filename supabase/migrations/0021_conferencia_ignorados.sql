-- 0021_conferencia_ignorados.sql — linhas do extrato do cartão que a conferência deve desconsiderar.
--
-- Ex.: pagamentos da fatura que não são lançados no app, e movimentos de teste de validação do cartão
-- (compras estornadas). A linha é identificada pela mesma chave usada nos vínculos, para valer em qualquer exportação.

create table public.conferencias_ignorados (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  chave_extrato   text not null,
  resumo          text not null,
  criado_em       timestamptz not null default now(),
  unique (familia_id, chave_extrato)
);

alter table public.conferencias_ignorados enable row level security;

create policy conferencias_ignorados_familia on public.conferencias_ignorados for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.conferencias_ignorados to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 21 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
