-- 0001_schema.sql — tabelas do app de despesas (ESPECIFICACAO.md §9)
-- Valores monetários em centavos (bigint). Datas de calendário em `date`.

create extension if not exists pgcrypto;

create table public.familias (
  id   uuid primary key default gen_random_uuid(),
  nome text not null
);

create table public.perfis (
  id                    uuid primary key references auth.users (id) on delete cascade,
  familia_id            uuid not null references public.familias (id),
  nome                  text not null,
  responsavel_padrao_id uuid -- FK adicionada abaixo, depois de `responsaveis`
);

-- Família do usuário logado. SECURITY DEFINER para não recursar nas políticas de `perfis`.
create or replace function public.minha_familia()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select familia_id from public.perfis where id = auth.uid()
$$;

create table public.contas (
  id                 uuid primary key default gen_random_uuid(),
  familia_id         uuid not null default public.minha_familia() references public.familias (id),
  nome               text not null check (length(trim(nome)) > 0),
  tipo               text not null check (tipo in ('cartao_credito', 'banco', 'dinheiro')),
  dia_fechamento     int check (dia_fechamento between 1 and 31),
  dia_vencimento     int check (dia_vencimento between 1 and 31),
  margem_alerta_dias int not null default 3 check (margem_alerta_dias between 0 and 15),
  ativa              boolean not null default true,
  constraint contas_cartao_dias check (
    tipo <> 'cartao_credito' or (dia_fechamento is not null and dia_vencimento is not null)
  )
);

create table public.grupos (
  id         uuid primary key default gen_random_uuid(),
  familia_id uuid not null default public.minha_familia() references public.familias (id),
  nome       text not null check (length(trim(nome)) > 0),
  ativo      boolean not null default true
);

create table public.subgrupos (
  id       uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.grupos (id) on delete cascade,
  nome     text not null check (length(trim(nome)) > 0),
  ativo    boolean not null default true
);

create table public.responsaveis (
  id         uuid primary key default gen_random_uuid(),
  familia_id uuid not null default public.minha_familia() references public.familias (id),
  nome       text not null check (length(trim(nome)) > 0),
  tipo       text not null check (tipo in ('familia', 'terceiro')),
  ativo      boolean not null default true
);

alter table public.perfis
  add constraint perfis_responsavel_padrao_fk
  foreign key (responsavel_padrao_id) references public.responsaveis (id);

create table public.despesas (
  id                     uuid primary key, -- gerado no cliente (idempotência)
  familia_id             uuid not null references public.familias (id),
  usuario_id             uuid not null references public.perfis (id),
  data                   date not null,
  valor_centavos         bigint not null check (valor_centavos > 0),
  forma_pagamento        text not null check (forma_pagamento in ('dinheiro', 'pix', 'debito', 'credito', 'boleto', 'outro')),
  conta_id               uuid references public.contas (id),
  grupo_id               uuid not null references public.grupos (id),
  subgrupo_id            uuid not null references public.subgrupos (id),
  loja                   text,
  descricao              text,
  qtd_parcelas           int not null default 1 check (qtd_parcelas between 1 and 72),
  primeira_fatura        date,
  fatura_confirmada      boolean not null default false,
  fatura_alterada_manual boolean not null default false,
  criado_em              timestamptz not null default now(),
  atualizado_em          timestamptz not null default now()
);

create table public.parcelas (
  id               uuid primary key default gen_random_uuid(),
  despesa_id       uuid not null references public.despesas (id) on delete cascade,
  numero           int not null,
  valor_centavos   bigint not null check (valor_centavos > 0),
  data_competencia date not null,
  data_desembolso  date not null,
  mes_fatura       date,
  unique (despesa_id, numero)
);

create table public.despesa_rateios (
  despesa_id     uuid not null references public.despesas (id) on delete cascade,
  responsavel_id uuid not null references public.responsaveis (id),
  valor_centavos bigint not null check (valor_centavos > 0),
  primary key (despesa_id, responsavel_id)
);

create table public.parcela_rateios (
  parcela_id     uuid not null references public.parcelas (id) on delete cascade,
  responsavel_id uuid not null references public.responsaveis (id),
  valor_centavos bigint not null check (valor_centavos > 0),
  recebido_em    date,
  primary key (parcela_id, responsavel_id)
);

create index despesas_familia_data_idx on public.despesas (familia_id, data);
create index despesas_loja_idx on public.despesas (familia_id, loja);
create index parcelas_despesa_idx on public.parcelas (despesa_id);
create index parcelas_competencia_idx on public.parcelas (data_competencia);
create index parcelas_desembolso_idx on public.parcelas (data_desembolso);
create index parcelas_fatura_idx on public.parcelas (mes_fatura);
create index parcela_rateios_resp_idx on public.parcela_rateios (responsavel_id) where recebido_em is null;
create index subgrupos_grupo_idx on public.subgrupos (grupo_id);
