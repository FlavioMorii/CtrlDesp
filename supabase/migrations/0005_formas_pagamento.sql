-- 0005_formas_pagamento.sql — formas de pagamento viram cadastro; contas passam a ser filhas da forma.
--
-- Antes: forma era texto fixo (dinheiro, pix, debito, credito, boleto, outro) e a conta tinha um "tipo".
-- Agora:  formas_pagamento (nome, tipo 'credito' | 'avista', exige_conta, ordem, ativo)
--         contas.forma_pagamento_id (obrigatório). Fechamento/vencimento só nas contas de formas 'credito'.
--
-- Conversão dos dados existentes:
--   - cada família ganha as 6 formas padrão (Crédito, Pix, Débito, Dinheiro, Boleto, Outro);
--   - cartões → Crédito; carteira (dinheiro) → Dinheiro; bancos → Pix, com uma cópia em Débito e outra em Boleto;
--   - despesas apontam para a nova forma e, se for Débito/Boleto, para a cópia da conta;
--   - despesas com forma "Outro" perdem o vínculo com conta (a conta pertence a outra forma).
-- O payload de `salvar_despesa` troca "forma_pagamento" (texto) por "forma_pagamento_id" (uuid).

create table public.formas_pagamento (
  id            uuid primary key default gen_random_uuid(),
  familia_id    uuid not null default public.minha_familia() references public.familias (id),
  nome          text not null check (length(trim(nome)) > 0),
  tipo          text not null check (tipo in ('credito', 'avista')),
  exige_conta   boolean not null default true,
  ordem         int not null default 0,
  ativo         boolean not null default true,
  codigo_legado text -- usado só nesta migration
);
create index formas_pagamento_familia_idx on public.formas_pagamento (familia_id);

insert into public.formas_pagamento (familia_id, nome, tipo, exige_conta, ordem, codigo_legado)
select f.id, x.nome, x.tipo, x.exige, x.ordem, x.cod
from public.familias f
cross join (values
  ('Crédito',  'credito', true,  1, 'credito'),
  ('Pix',      'avista',  true,  2, 'pix'),
  ('Débito',   'avista',  true,  3, 'debito'),
  ('Dinheiro', 'avista',  true,  4, 'dinheiro'),
  ('Boleto',   'avista',  true,  5, 'boleto'),
  ('Outro',    'avista',  false, 6, 'outro')
) as x(nome, tipo, exige, ordem, cod);

-- ----- Contas ----------------------------------------------------------------
alter table public.contas add column forma_pagamento_id uuid references public.formas_pagamento (id);

update public.contas c set forma_pagamento_id = fp.id
from public.formas_pagamento fp
where fp.familia_id = c.familia_id
  and fp.codigo_legado = case c.tipo when 'cartao_credito' then 'credito' when 'dinheiro' then 'dinheiro' else 'pix' end;

create temporary table mapa_contas (conta_antiga uuid, codigo text, conta_nova uuid);
insert into mapa_contas
select c.id, x.cod, gen_random_uuid()
from public.contas c cross join (values ('debito'), ('boleto')) as x(cod)
where c.tipo = 'banco';

insert into public.contas (id, familia_id, nome, tipo, margem_alerta_dias, ativa, forma_pagamento_id)
select m.conta_nova, c.familia_id, c.nome, c.tipo, c.margem_alerta_dias, c.ativa, fp.id
from mapa_contas m
join public.contas c on c.id = m.conta_antiga
join public.formas_pagamento fp on fp.familia_id = c.familia_id and fp.codigo_legado = m.codigo;

-- ----- Despesas ----------------------------------------------------------------
alter table public.despesas add column forma_pagamento_id uuid references public.formas_pagamento (id);

update public.despesas d set forma_pagamento_id = fp.id
from public.formas_pagamento fp
where fp.familia_id = d.familia_id and fp.codigo_legado = d.forma_pagamento;

update public.despesas d set conta_id = m.conta_nova
from mapa_contas m
where d.conta_id = m.conta_antiga and d.forma_pagamento = m.codigo;

update public.despesas set conta_id = null where forma_pagamento = 'outro';

drop table mapa_contas;

-- Views dependem das colunas antigas: recriadas no fim.
drop view if exists public.v_meus_gastos;
drop view if exists public.v_faturas;
drop view if exists public.v_a_receber;

alter table public.despesas drop column forma_pagamento;
alter table public.despesas alter column forma_pagamento_id set not null;
create index despesas_forma_idx on public.despesas (forma_pagamento_id);

alter table public.contas drop constraint if exists contas_cartao_dias;
alter table public.contas drop column tipo;
alter table public.contas alter column forma_pagamento_id set not null;
create index contas_forma_idx on public.contas (forma_pagamento_id);

alter table public.formas_pagamento drop column codigo_legado;

-- ----- Regras de integridade --------------------------------------------------
-- Conta: forma da mesma família; cartão de crédito exige fechamento e vencimento;
-- não pode trocar de forma se já tiver despesas.
create or replace function public.contas_validar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_forma public.formas_pagamento%rowtype;
begin
  select * into v_forma from public.formas_pagamento where id = new.forma_pagamento_id;
  if not found or v_forma.familia_id <> new.familia_id then
    raise exception 'Forma de pagamento da conta não encontrada.';
  end if;
  if v_forma.tipo = 'credito' and (new.dia_fechamento is null or new.dia_vencimento is null) then
    raise exception 'Informe os dias de fechamento e vencimento do cartão.';
  end if;
  if tg_op = 'UPDATE' and new.forma_pagamento_id <> old.forma_pagamento_id
     and exists (select 1 from public.despesas where conta_id = new.id) then
    raise exception 'A conta "%" já tem despesas e não pode mudar de forma de pagamento.', new.nome;
  end if;
  return new;
end;
$$;

create trigger contas_validar_trg
before insert or update on public.contas
for each row execute function public.contas_validar();

-- Forma: o tipo (crédito/à vista) não muda depois que há contas ou despesas.
create or replace function public.formas_pagamento_validar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.tipo <> old.tipo and (
       exists (select 1 from public.contas where forma_pagamento_id = new.id)
    or exists (select 1 from public.despesas where forma_pagamento_id = new.id)) then
    raise exception 'Não é possível mudar o tipo de "%": ela já tem contas ou despesas.', old.nome;
  end if;
  return new;
end;
$$;

create trigger formas_pagamento_validar_trg
before update on public.formas_pagamento
for each row execute function public.formas_pagamento_validar();

revoke execute on function public.contas_validar(), public.formas_pagamento_validar() from anon, public;

-- ----- RLS e permissões --------------------------------------------------------
alter table public.formas_pagamento enable row level security;
create policy formas_pagamento_all on public.formas_pagamento for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());
revoke all on public.formas_pagamento from anon;
grant select, insert, update, delete on public.formas_pagamento to authenticated;

-- ----- salvar_despesa (nova versão) ------------------------------------------
create or replace function public.salvar_despesa(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_familia      uuid := public.minha_familia();
  v_id           uuid;
  v_esperado     timestamptz;
  v_existente    public.despesas%rowtype;
  v_existe       boolean;
  v_data         date;
  v_valor        bigint;
  v_forma_id     uuid;
  v_forma        public.formas_pagamento%rowtype;
  v_credito      boolean;
  v_conta_id     uuid;
  v_conta        public.contas%rowtype;
  v_grupo_id     uuid;
  v_subgrupo_id  uuid;
  v_qtd          int;
  v_primeira     date;
  v_soma         bigint;
  v_qtd_json     int;
  v_parcela      jsonb;
  v_numero       int;
  v_parcela_id   uuid;
  v_rateio       jsonb;
  v_mes          date;
  v_agora        timestamptz := clock_timestamp();
  v_recebidos    jsonb;
  v_resultado    text;
begin
  if v_familia is null then
    raise exception 'Seu usuário não está vinculado a uma família.';
  end if;

  v_id := nullif(payload->>'id', '')::uuid;
  if v_id is null then
    raise exception 'Despesa sem identificador.';
  end if;
  v_esperado := nullif(payload->>'atualizado_em_esperado', '')::timestamptz;

  select * into v_existente from public.despesas where id = v_id for update;
  v_existe := found;

  if v_existe then
    if v_existente.familia_id <> v_familia then
      raise exception 'Despesa não encontrada.';
    end if;
    if v_esperado is null then
      -- Reenvio de uma criação que já foi gravada (ex.: a resposta se perdeu): idempotente.
      return jsonb_build_object('id', v_id, 'atualizado_em', v_existente.atualizado_em, 'resultado', 'ja_existia');
    end if;
    if v_existente.atualizado_em <> v_esperado then
      raise exception 'Esta despesa foi alterada por outro usuário. Recarregue e revise.';
    end if;
  elsif v_esperado is not null then
    raise exception 'Esta despesa foi excluída por outro usuário.';
  end if;

  -- ----- Campos básicos ---------------------------------------------------
  v_data        := (payload->>'data')::date;
  v_valor       := (payload->>'valor_centavos')::bigint;
  v_forma_id    := nullif(payload->>'forma_pagamento_id', '')::uuid;
  v_conta_id    := nullif(payload->>'conta_id', '')::uuid;
  v_grupo_id    := nullif(payload->>'grupo_id', '')::uuid;
  v_subgrupo_id := nullif(payload->>'subgrupo_id', '')::uuid;
  v_qtd         := coalesce((payload->>'qtd_parcelas')::int, 1);
  v_primeira    := nullif(payload->>'primeira_fatura', '')::date;

  if v_data is null then raise exception 'Informe a data.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'O valor deve ser maior que zero.'; end if;
  select * into v_forma from public.formas_pagamento where id = v_forma_id and familia_id = v_familia;
  if not found then raise exception 'Forma de pagamento não encontrada.'; end if;
  if not v_forma.ativo and not (v_existe and v_existente.forma_pagamento_id = v_forma_id) then
    raise exception 'A forma de pagamento "%" está inativa.', v_forma.nome;
  end if;
  v_credito := v_forma.tipo = 'credito';

  -- ----- Conta x forma de pagamento ----------------------------------------
  if v_conta_id is null then
    if v_forma.exige_conta then
      raise exception 'Escolha a conta para a forma de pagamento "%".', v_forma.nome;
    end if;
  else
    select * into v_conta from public.contas where id = v_conta_id and familia_id = v_familia;
    if not found then raise exception 'Conta não encontrada.'; end if;
    if not v_conta.ativa and not (v_existe and v_existente.conta_id = v_conta_id) then
      raise exception 'A conta "%" está inativa. Escolha outra conta.', v_conta.nome;
    end if;
    if v_conta.forma_pagamento_id <> v_forma_id then
      raise exception 'A conta "%" não pertence à forma de pagamento "%".', v_conta.nome, v_forma.nome;
    end if;
    if v_credito and (v_conta.dia_fechamento is null or v_conta.dia_vencimento is null) then
      raise exception 'O cartão "%" não tem dia de fechamento e vencimento.', v_conta.nome;
    end if;
  end if;

  -- ----- Grupo / subgrupo --------------------------------------------------
  if v_grupo_id is null or v_subgrupo_id is null then
    raise exception 'Informe o grupo e o subgrupo.';
  end if;
  if not exists (
    select 1 from public.grupos where id = v_grupo_id and familia_id = v_familia
      and (ativo or (v_existe and v_existente.grupo_id = v_grupo_id))
  ) then
    raise exception 'Grupo não encontrado ou inativo.';
  end if;
  if not exists (
    select 1 from public.subgrupos where id = v_subgrupo_id and grupo_id = v_grupo_id
      and (ativo or (v_existe and v_existente.subgrupo_id = v_subgrupo_id))
  ) then
    raise exception 'Subgrupo não encontrado, inativo ou de outro grupo.';
  end if;

  -- ----- Crédito / parcelas ------------------------------------------------
  if v_credito and v_conta_id is null then
    raise exception 'Compras no crédito precisam de um cartão.';
  end if;
  if v_credito then
    if v_qtd < 1 or v_qtd > 72 then raise exception 'Número de parcelas inválido.'; end if;
    if v_primeira is null then raise exception 'Informe a fatura da 1ª parcela.'; end if;
    if extract(day from v_primeira) <> 1 then raise exception 'A fatura da 1ª parcela deve ser o 1º dia do mês.'; end if;
  else
    if v_qtd <> 1 then raise exception 'Somente compras no crédito podem ser parceladas.'; end if;
    if v_primeira is not null then raise exception 'Só compras no crédito têm fatura.'; end if;
  end if;

  if jsonb_typeof(payload->'parcelas') <> 'array' then raise exception 'Parcelas ausentes.'; end if;
  if jsonb_typeof(payload->'rateios') <> 'array' then raise exception 'Rateios ausentes.'; end if;

  select count(*), coalesce(sum((p->>'valor_centavos')::bigint), 0)
    into v_qtd_json, v_soma
    from jsonb_array_elements(payload->'parcelas') p;
  if v_qtd_json <> v_qtd then
    raise exception 'Quantidade de parcelas (%) diferente do informado (%).', v_qtd_json, v_qtd;
  end if;
  if v_soma <> v_valor then
    raise exception 'A soma das parcelas (%) é diferente do valor da despesa (%).', v_soma, v_valor;
  end if;

  for v_parcela in select * from jsonb_array_elements(payload->'parcelas') loop
    v_numero := (v_parcela->>'numero')::int;
    if v_numero is null or v_numero < 1 or v_numero > v_qtd then raise exception 'Número de parcela inválido.'; end if;
    if (v_parcela->>'valor_centavos')::bigint <= 0 then raise exception 'Parcela % com valor inválido.', v_numero; end if;
    if (v_parcela->>'data_competencia')::date <> v_data then
      raise exception 'Parcela % com data de competência diferente da data da compra.', v_numero;
    end if;
    if v_credito then
      v_mes := (v_primeira + make_interval(months => v_numero - 1))::date;
      if nullif(v_parcela->>'mes_fatura', '')::date is distinct from v_mes then
        raise exception 'Parcela % com mês de fatura incorreto.', v_numero;
      end if;
      if date_trunc('month', (v_parcela->>'data_desembolso')::date)::date <> v_mes then
        raise exception 'Parcela % com vencimento fora do mês da fatura.', v_numero;
      end if;
    else
      if nullif(v_parcela->>'mes_fatura', '') is not null or (v_parcela->>'data_desembolso')::date <> v_data then
        raise exception 'Datas da parcela inconsistentes para pagamento fora do crédito.';
      end if;
    end if;

    select coalesce(sum((r->>'valor_centavos')::bigint), 0) into v_soma
      from jsonb_array_elements(v_parcela->'rateios') r;
    if v_soma <> (v_parcela->>'valor_centavos')::bigint then
      raise exception 'A divisão da parcela % não soma o valor da parcela.', v_numero;
    end if;
  end loop;

  if (select count(distinct (p->>'numero')::int) from jsonb_array_elements(payload->'parcelas') p) <> v_qtd then
    raise exception 'Números de parcela repetidos.';
  end if;

  -- ----- Rateios -----------------------------------------------------------
  select coalesce(sum((r->>'valor_centavos')::bigint), 0) into v_soma
    from jsonb_array_elements(payload->'rateios') r;
  if v_soma <> v_valor then
    raise exception 'A soma da divisão (%) é diferente do valor da despesa (%).', v_soma, v_valor;
  end if;
  if exists (select 1 from jsonb_array_elements(payload->'rateios') r where (r->>'valor_centavos')::bigint <= 0) then
    raise exception 'Divisão com valor zero ou negativo.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(payload->'rateios') r
    where not exists (
      select 1 from public.responsaveis x
      where x.id = (r->>'responsavel_id')::uuid and x.familia_id = v_familia)
  ) then
    raise exception 'Responsável da divisão não encontrado.';
  end if;
  -- Cada responsável: soma nas parcelas = valor informado para ele.
  if exists (
    with por_parcela as (
      select (r->>'responsavel_id')::uuid as resp, sum((r->>'valor_centavos')::bigint) as total
      from jsonb_array_elements(payload->'parcelas') p, jsonb_array_elements(p->'rateios') r
      group by 1
    ), por_despesa as (
      select (r->>'responsavel_id')::uuid as resp, sum((r->>'valor_centavos')::bigint) as total
      from jsonb_array_elements(payload->'rateios') r group by 1
    )
    select 1 from por_parcela pp full join por_despesa pd on pd.resp = pp.resp
    where pp.total is distinct from pd.total
  ) then
    raise exception 'A divisão das parcelas não confere com a divisão da despesa.';
  end if;

  -- ----- Gravação ----------------------------------------------------------
  if v_existe then
    -- Guarda o que já foi recebido para reaplicar nas novas parcelas (mesmo nº e responsável).
    select coalesce(jsonb_agg(jsonb_build_object('numero', p.numero, 'resp', pr.responsavel_id, 'em', pr.recebido_em)), '[]')
      into v_recebidos
      from public.parcelas p join public.parcela_rateios pr on pr.parcela_id = p.id
      where p.despesa_id = v_id and pr.recebido_em is not null;

    update public.despesas set
      data = v_data, valor_centavos = v_valor, forma_pagamento_id = v_forma_id, conta_id = v_conta_id,
      grupo_id = v_grupo_id, subgrupo_id = v_subgrupo_id,
      loja = nullif(trim(payload->>'loja'), ''), descricao = nullif(trim(payload->>'descricao'), ''),
      qtd_parcelas = v_qtd, primeira_fatura = v_primeira,
      fatura_confirmada = coalesce((payload->>'fatura_confirmada')::boolean, false),
      fatura_alterada_manual = coalesce((payload->>'fatura_alterada_manual')::boolean, false),
      atualizado_em = v_agora
    where id = v_id;
    delete from public.parcelas where despesa_id = v_id;
    delete from public.despesa_rateios where despesa_id = v_id;
    v_resultado := 'atualizada';
  else
    v_recebidos := '[]';
    insert into public.despesas (
      id, familia_id, usuario_id, data, valor_centavos, forma_pagamento_id, conta_id, grupo_id, subgrupo_id,
      loja, descricao, qtd_parcelas, primeira_fatura, fatura_confirmada, fatura_alterada_manual,
      criado_em, atualizado_em
    ) values (
      v_id, v_familia, auth.uid(), v_data, v_valor, v_forma_id, v_conta_id, v_grupo_id, v_subgrupo_id,
      nullif(trim(payload->>'loja'), ''), nullif(trim(payload->>'descricao'), ''), v_qtd, v_primeira,
      coalesce((payload->>'fatura_confirmada')::boolean, false),
      coalesce((payload->>'fatura_alterada_manual')::boolean, false),
      v_agora, v_agora
    );
    v_resultado := 'criada';
  end if;

  insert into public.despesa_rateios (despesa_id, responsavel_id, valor_centavos)
  select v_id, (r->>'responsavel_id')::uuid, (r->>'valor_centavos')::bigint
  from jsonb_array_elements(payload->'rateios') r;

  for v_parcela in select * from jsonb_array_elements(payload->'parcelas') loop
    insert into public.parcelas (despesa_id, numero, valor_centavos, data_competencia, data_desembolso, mes_fatura)
    values (
      v_id, (v_parcela->>'numero')::int, (v_parcela->>'valor_centavos')::bigint,
      (v_parcela->>'data_competencia')::date, (v_parcela->>'data_desembolso')::date,
      nullif(v_parcela->>'mes_fatura', '')::date
    ) returning id into v_parcela_id;

    for v_rateio in select * from jsonb_array_elements(v_parcela->'rateios') loop
      insert into public.parcela_rateios (parcela_id, responsavel_id, valor_centavos, recebido_em)
      values (
        v_parcela_id, (v_rateio->>'responsavel_id')::uuid, (v_rateio->>'valor_centavos')::bigint,
        (select (x->>'em')::date from jsonb_array_elements(v_recebidos) x
          where (x->>'numero')::int = (v_parcela->>'numero')::int
            and (x->>'resp')::uuid = (v_rateio->>'responsavel_id')::uuid
          limit 1)
      );
    end loop;
  end loop;

  return jsonb_build_object('id', v_id, 'atualizado_em', v_agora, 'resultado', v_resultado);
end;
$$;


revoke execute on function public.salvar_despesa(jsonb) from anon, public;
grant execute on function public.salvar_despesa(jsonb) to authenticated;

-- ----- Views (recriadas) ------------------------------------------------------
create view public.v_meus_gastos with (security_invoker = true) as
select
  p.id               as parcela_id,
  d.id               as despesa_id,
  d.familia_id,
  d.usuario_id,
  d.forma_pagamento_id,
  fp.nome            as forma_nome,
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
join public.despesas d          on d.id = p.despesa_id
join public.formas_pagamento fp on fp.id = d.forma_pagamento_id
join public.parcela_rateios pr  on pr.parcela_id = p.id
join public.responsaveis r      on r.id = pr.responsavel_id
where r.tipo = 'familia';

create view public.v_faturas with (security_invoker = true) as
with base as (
  select d.familia_id, d.conta_id, p.mes_fatura, p.data_desembolso, p.id as parcela_id, p.valor_centavos
  from public.parcelas p
  join public.despesas d on d.id = p.despesa_id
  where p.mes_fatura is not null and d.conta_id is not null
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

create view public.v_a_receber with (security_invoker = true) as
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

revoke all on public.v_meus_gastos, public.v_faturas, public.v_a_receber from anon;
grant select on public.v_meus_gastos, public.v_faturas, public.v_a_receber to authenticated;
