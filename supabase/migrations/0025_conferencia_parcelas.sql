-- Situação de cada parcela de cartão na última conferência de fatura em que ela entrou.
-- • conferida = true: a parcela foi encontrada no extrato do banco (automaticamente ou por vínculo).
-- • conferida = false: a fatura dela foi conferida e a parcela não apareceu no extrato.
-- • sem linha: a fatura dela ainda não foi conferida.
-- A listagem de despesas usa esta tabela para mostrar se o lançamento de cartão foi conferido.
-- A chave é (despesa_id, numero), porque salvar_despesa recria as parcelas ao editar.

create table if not exists public.conferencias_parcelas (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  despesa_id      uuid not null references public.despesas (id) on delete cascade,
  numero          int not null check (numero >= 1),
  mes_fatura      date,
  conferida       boolean not null,
  atualizado_em   timestamptz not null default now(),
  unique (familia_id, despesa_id, numero)
);

create index if not exists conferencias_parcelas_mes_idx on public.conferencias_parcelas (familia_id, mes_fatura);

alter table public.conferencias_parcelas enable row level security;

drop policy if exists conferencias_parcelas_familia on public.conferencias_parcelas;
create policy conferencias_parcelas_familia on public.conferencias_parcelas for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.conferencias_parcelas to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 25 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
