-- 0017_conferencias_saldo.sql — conferência do saldo de uma conta (ex.: tag de pedágio).
--
-- Cada conferência guarda o saldo informado pelo extrato em uma data. A próxima conferência
-- compara esse saldo com o saldo esperado (saldo anterior − consumo lançado no período).

create table public.conferencias_saldo (
  id              uuid primary key default gen_random_uuid(),
  conta_id        uuid not null references public.contas (id) on delete cascade,
  data            date not null,
  saldo_centavos  bigint not null,
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  criado_em       timestamptz not null default now()
);

create index conferencias_saldo_conta_idx on public.conferencias_saldo (conta_id, data);

alter table public.conferencias_saldo enable row level security;

create policy conferencias_saldo_familia on public.conferencias_saldo for all to authenticated
  using (exists (select 1 from public.contas c where c.id = conta_id and c.familia_id = public.minha_familia()))
  with check (exists (select 1 from public.contas c where c.id = conta_id and c.familia_id = public.minha_familia()));

grant select, insert, delete on public.conferencias_saldo to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 17 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
