-- 0022_recebimentos_e_log_conferencia.sql
--
-- • recebimentos: histórico de cada valor recebido de terceiros (data e descrição opcionais).
--   As baixas nas parcelas continuam em parcela_rateios; aqui fica o registro do recebimento em si.
-- • conferencias_arquivos: log de cada processamento de arquivo de conferência de fatura (quem, quando, resultado).

create table public.recebimentos (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  responsavel_id  uuid not null references public.responsaveis (id) on delete cascade,
  valor_centavos  bigint not null check (valor_centavos > 0),
  data            date not null,
  descricao       text,
  origem          text not null check (origem in ('terceiro', 'parcela')),
  criado_em       timestamptz not null default now()
);
create index recebimentos_familia_idx on public.recebimentos (familia_id, responsavel_id, data);

alter table public.recebimentos enable row level security;

create policy recebimentos_familia on public.recebimentos for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.recebimentos to authenticated;

create table public.conferencias_arquivos (
  id               uuid primary key default gen_random_uuid(),
  familia_id       uuid not null default public.minha_familia() references public.familias (id),
  criado_por       uuid not null default auth.uid() references public.perfis (id),
  nome_arquivo     text not null,
  mes_fatura       date,
  mes_vencimento   date,
  linhas           int not null,
  conferidos       int not null,
  nao_lancados     int not null,
  nao_no_extrato   int not null,
  ignorados        int not null,
  soma_extrato     bigint not null,
  criado_em        timestamptz not null default now()
);
create index conferencias_arquivos_familia_idx on public.conferencias_arquivos (familia_id, criado_em);

alter table public.conferencias_arquivos enable row level security;

create policy conferencias_arquivos_familia on public.conferencias_arquivos for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.conferencias_arquivos to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 22 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
