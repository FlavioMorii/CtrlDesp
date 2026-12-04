-- 0027_recorrentes_ajustes_do_mes.sql — valor de um mês de uma recorrência, ajustado sem confirmar o mês.
--
-- Ex.: a conta de energia chega e o valor do mês muda. O ajuste vale para o total previsto,
-- mas o mês continua pendente até a conta ser paga (confirmação). Ao confirmar, o ajuste é removido.

create table public.recorrentes_ajustes (
  recorrente_id   uuid not null references public.recorrentes (id) on delete cascade,
  mes             date not null,
  valor_centavos  bigint not null check (valor_centavos > 0),
  atualizado_em   timestamptz not null default now(),
  primary key (recorrente_id, mes)
);

alter table public.recorrentes_ajustes enable row level security;

create policy recorrentes_ajustes_familia on public.recorrentes_ajustes for all to authenticated
  using (exists (select 1 from public.recorrentes r where r.id = recorrente_id and r.familia_id = public.minha_familia()))
  with check (exists (select 1 from public.recorrentes r where r.id = recorrente_id and r.familia_id = public.minha_familia()));

grant select, insert, update, delete on public.recorrentes_ajustes to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 27 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
