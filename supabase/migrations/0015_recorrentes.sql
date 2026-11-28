-- 0015_recorrentes.sql — despesas recorrentes (fixas ou variáveis) confirmadas mês a mês.
--
-- • recorrentes: o cadastro. "modelo" guarda os dados do lançamento (forma, conta, grupo,
--   subgrupo, loja, descrição e divisão em percentual). Mudanças valem para os meses ainda não
--   confirmados, porque esses meses são calculados a partir do cadastro.
-- • recorrentes_meses: o que já foi resolvido em cada mês — confirmado (vira despesa) ou pulado.

create table public.recorrentes (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  nome            text not null check (length(trim(nome)) > 0),
  tipo            text not null check (tipo in ('fixo', 'variavel')),
  valor_centavos  bigint not null check (valor_centavos > 0),
  dia_do_mes      int not null check (dia_do_mes between 1 and 31),
  inicio          date not null check (extract(day from inicio) = 1),
  fim             date check (fim is null or (extract(day from fim) = 1 and fim >= inicio)),
  ativo           boolean not null default true,
  modelo          jsonb not null,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

create index recorrentes_familia_idx on public.recorrentes (familia_id);

create table public.recorrentes_meses (
  recorrente_id   uuid not null references public.recorrentes (id) on delete cascade,
  mes             date not null check (extract(day from mes) = 1),
  status          text not null check (status in ('confirmada', 'pulada')),
  despesa_id      uuid references public.despesas (id) on delete set null,
  valor_centavos  bigint check (valor_centavos is null or valor_centavos > 0),
  confirmado_em   timestamptz not null default now(),
  primary key (recorrente_id, mes)
);

alter table public.recorrentes enable row level security;
alter table public.recorrentes_meses enable row level security;

create policy recorrentes_familia on public.recorrentes for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

create policy recorrentes_meses_familia on public.recorrentes_meses for all to authenticated
  using (exists (select 1 from public.recorrentes r where r.id = recorrente_id and r.familia_id = public.minha_familia()))
  with check (exists (select 1 from public.recorrentes r where r.id = recorrente_id and r.familia_id = public.minha_familia()));

grant select, insert, update, delete on public.recorrentes, public.recorrentes_meses to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 15 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
