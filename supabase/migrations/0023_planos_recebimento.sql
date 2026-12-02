-- 0023_planos_recebimento.sql — plano de pagamento combinado com um terceiro, para acompanhamento.
--
-- Ex.: o terceiro paga R$ 1.000,00 em 12 parcelas a partir de jan/2027. Não altera o cartão nem as parcelas
-- das compras: é só um cronograma. Os pagamentos vêm do histórico de recebimentos (tabela recebimentos),
-- aplicados ao plano em ordem de data.

create table public.planos_recebimento (
  id                  uuid primary key default gen_random_uuid(),
  familia_id          uuid not null default public.minha_familia() references public.familias (id),
  criado_por          uuid not null default auth.uid() references public.perfis (id),
  responsavel_id      uuid not null references public.responsaveis (id) on delete cascade,
  descricao           text,
  valor_total_centavos bigint not null check (valor_total_centavos > 0),
  parcelas            int not null check (parcelas between 1 and 120),
  primeira_data       date not null,
  criado_em           timestamptz not null default now()
);
create index planos_recebimento_familia_idx on public.planos_recebimento (familia_id, responsavel_id);

alter table public.planos_recebimento enable row level security;

create policy planos_recebimento_familia on public.planos_recebimento for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.planos_recebimento to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 23 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
