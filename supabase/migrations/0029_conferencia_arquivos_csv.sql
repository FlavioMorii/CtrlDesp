-- 0029_conferencia_arquivos_csv.sql — arquivo CSV de conferência de fatura guardado no banco.
--
-- Assim, o último arquivo carregado aparece em qualquer aparelho e para qualquer pessoa da família,
-- e pode ser vinculado depois. Cada envio gera uma linha; vale a mais recente.

create table public.conferencias_csv (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  nome_arquivo    text not null,
  conteudo        text not null,
  criado_em       timestamptz not null default now()
);
create index conferencias_csv_familia_idx on public.conferencias_csv (familia_id, criado_em);

alter table public.conferencias_csv enable row level security;

create policy conferencias_csv_familia on public.conferencias_csv for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.conferencias_csv to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 29 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
