-- 0018_lancamentos_pendentes.sql — lançamentos incompletos guardados para completar depois.
--
-- Não são despesas: não entram em totais, faturas nem gráficos até serem completados.
-- "dados" guarda o que já foi preenchido (valor, data, loja, descrição, forma, conta, grupo…).

create table public.lancamentos_pendentes (
  id             uuid primary key default gen_random_uuid(),
  familia_id     uuid not null default public.minha_familia() references public.familias (id),
  criado_por     uuid not null default auth.uid() references public.perfis (id),
  dados          jsonb not null,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

create index lancamentos_pendentes_familia_idx on public.lancamentos_pendentes (familia_id, criado_em);

alter table public.lancamentos_pendentes enable row level security;

create policy lancamentos_pendentes_familia on public.lancamentos_pendentes for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.lancamentos_pendentes to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 18 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
