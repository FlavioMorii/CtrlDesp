-- 0026_conferencia_recusas.sql — pares automáticos que a pessoa desfez na conferência de fatura.
--
-- O pareamento automático (mesmo cartão, valor e parcela) pode errar quando há lançamentos de mesmo valor.
-- Ao desfazer um par automático, a recusa fica guardada: a conferência não volta a casar essa linha
-- com essa parcela, e a pessoa pode vincular a correta. A chave é a mesma usada nos vínculos.

create table public.conferencias_recusas (
  id              uuid primary key default gen_random_uuid(),
  familia_id      uuid not null default public.minha_familia() references public.familias (id),
  criado_por      uuid not null default auth.uid() references public.perfis (id),
  chave_extrato   text not null,
  despesa_id      uuid not null references public.despesas (id) on delete cascade,
  numero          int not null check (numero >= 1),
  resumo          text not null,
  criado_em       timestamptz not null default now(),
  unique (familia_id, chave_extrato, despesa_id, numero)
);

alter table public.conferencias_recusas enable row level security;

create policy conferencias_recusas_familia on public.conferencias_recusas for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.conferencias_recusas to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 26 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
