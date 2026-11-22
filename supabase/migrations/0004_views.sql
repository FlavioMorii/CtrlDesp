-- 0004_views.sql — visões de consumo, faturas e valores a receber.
-- security_invoker = true: as views respeitam o RLS do usuário que consulta.

-- Meus gastos: parte dos responsáveis "familia" em cada parcela.
create or replace view public.v_meus_gastos with (security_invoker = true) as
select
  p.id               as parcela_id,
  d.id               as despesa_id,
  d.familia_id,
  d.usuario_id,
  d.forma_pagamento,
  d.conta_id,
  d.grupo_id,
  d.subgrupo_id,
  d.loja,
  d.descricao,
  p.numero,
  d.qtd_parcelas,
  p.data_competencia,
  p.data_desembolso,
  p.mes_fatura,
  pr.responsavel_id,
  r.nome             as responsavel_nome,
  pr.valor_centavos
from public.parcelas p
join public.despesas d         on d.id = p.despesa_id
join public.parcela_rateios pr on pr.parcela_id = p.id
join public.responsaveis r     on r.id = pr.responsavel_id
where r.tipo = 'familia';

-- Faturas: por cartão e mês da fatura, total cheio e soma por responsável.
create or replace view public.v_faturas with (security_invoker = true) as
with base as (
  select d.familia_id, d.conta_id, p.mes_fatura, p.data_desembolso, p.id as parcela_id, p.valor_centavos
  from public.parcelas p
  join public.despesas d on d.id = p.despesa_id
  where d.forma_pagamento = 'credito' and p.mes_fatura is not null
), por_resp as (
  select b.conta_id, b.mes_fatura, pr.responsavel_id, r.nome, r.tipo, sum(pr.valor_centavos) as valor_centavos
  from base b
  join public.parcela_rateios pr on pr.parcela_id = b.parcela_id
  join public.responsaveis r on r.id = pr.responsavel_id
  group by 1, 2, 3, 4, 5
)
select
  b.familia_id,
  b.conta_id,
  c.nome                         as conta_nome,
  b.mes_fatura,
  max(b.data_desembolso)         as vencimento,
  sum(b.valor_centavos)::bigint  as total_centavos,
  (select coalesce(sum(x.valor_centavos), 0)::bigint from por_resp x
    where x.conta_id = b.conta_id and x.mes_fatura = b.mes_fatura and x.tipo = 'familia') as familia_centavos,
  (select coalesce(sum(x.valor_centavos), 0)::bigint from por_resp x
    where x.conta_id = b.conta_id and x.mes_fatura = b.mes_fatura and x.tipo = 'terceiro') as terceiros_centavos,
  (select coalesce(jsonb_agg(jsonb_build_object(
            'responsavel_id', x.responsavel_id, 'nome', x.nome, 'tipo', x.tipo, 'valor_centavos', x.valor_centavos)
          order by x.tipo, x.nome), '[]'::jsonb)
     from por_resp x where x.conta_id = b.conta_id and x.mes_fatura = b.mes_fatura) as por_responsavel
from base b
join public.contas c on c.id = b.conta_id
group by b.familia_id, b.conta_id, c.nome, b.mes_fatura;

-- A receber: partes de terceiros ainda não recebidas.
create or replace view public.v_a_receber with (security_invoker = true) as
select
  pr.parcela_id,
  pr.responsavel_id,
  r.nome             as responsavel_nome,
  pr.valor_centavos,
  p.despesa_id,
  p.numero,
  d.qtd_parcelas,
  d.familia_id,
  d.data,
  d.loja,
  d.descricao,
  d.conta_id,
  p.data_desembolso,
  p.mes_fatura,
  coalesce(p.mes_fatura, date_trunc('month', p.data_desembolso)::date) as mes_referencia
from public.parcela_rateios pr
join public.responsaveis r on r.id = pr.responsavel_id
join public.parcelas p     on p.id = pr.parcela_id
join public.despesas d     on d.id = p.despesa_id
where r.tipo = 'terceiro' and pr.recebido_em is null;

grant select on public.v_meus_gastos, public.v_faturas, public.v_a_receber to authenticated;
revoke all on public.v_meus_gastos, public.v_faturas, public.v_a_receber from anon;
