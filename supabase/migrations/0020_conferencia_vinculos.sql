-- 0020_conferencia_vinculos.sql — vínculos feitos à mão na conferência de fatura, guardados para as próximas conferências.
--
-- • chave_extrato: identifica a linha do CSV (final do cartão, data, descrição normalizada, valor e parcela).
--   Assim, o mesmo lançamento reaparece igual em exportações de períodos diferentes (ex.: 10 dias e depois 20 dias).
-- • despesa_id + numero: identificam a parcela no app. Usa-se a despesa (e não o id da parcela) porque
--   salvar_despesa recria as parcelas ao editar a despesa; o id da despesa se mantém.

create table public.conferencias_vinculos (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  chave_extrato   text not null,
  despesa_id      uuid not null references public.despesas (id) on delete cascade,
  numero          int not null check (numero >= 1),
  divergente      boolean not null default false,
  resumo          text not null,
  criado_em       timestamptz not null default now(),
  unique (familia_id, chave_extrato),
  unique (familia_id, despesa_id, numero)
);

alter table public.conferencias_vinculos enable row level security;

create policy conferencias_vinculos_familia on public.conferencias_vinculos for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.conferencias_vinculos to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 20 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
