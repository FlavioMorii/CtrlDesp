-- 0012_recebimento_parcial.sql — recebimento parcial de terceiros e baixa automática pelos mais antigos.
--
-- • parcela_rateios.recebido_centavos guarda quanto do valor do terceiro já foi recebido.
--   recebido_em continua sendo a data em que o valor ficou totalmente recebido (como antes).
-- • Ao marcar/desmarcar "recebido" (recebido_em), o valor recebido acompanha: total ou zero.
-- • receber_item: recebe um valor numa parcela específica.
-- • receber_de_terceiro: recebe um valor de um terceiro e dá baixa nas parcelas em aberto,
--   começando pelas compras mais antigas.
-- • salvar_despesa (ao editar) preserva o que já foi recebido, parcial ou total.

alter table public.parcela_rateios
  add column recebido_centavos bigint not null default 0
  check (recebido_centavos >= 0 and recebido_centavos <= valor_centavos);

-- Quem já estava recebido totalmente recebe o valor inteiro.
update public.parcela_rateios set recebido_centavos = valor_centavos where recebido_em is not null;

create or replace function public.parcela_rateios_recebido_sincronizar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.recebido_em is null then
    new.recebido_centavos := 0;
  else
    new.recebido_centavos := new.valor_centavos;
  end if;
  return new;
end;
$$;

create trigger parcela_rateios_recebido_sincronizar_trg
  before update of recebido_em on public.parcela_rateios
  for each row execute function public.parcela_rateios_recebido_sincronizar();

-- Recebe um valor numa parcela (rateio do terceiro).
create or replace function public.receber_item(p_parcela_id uuid, p_responsavel_id uuid, p_valor bigint, p_data date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pr public.parcela_rateios%rowtype;
  v_familia uuid := public.minha_familia();
begin
  if v_familia is null then raise exception 'Seu usuário não está vinculado a uma família.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if p_data is null then raise exception 'Informe a data do recebimento.'; end if;

  select pr.* into v_pr
    from public.parcela_rateios pr
    join public.parcelas p on p.id = pr.parcela_id
    join public.despesas d on d.id = p.despesa_id
    join public.responsaveis r on r.id = pr.responsavel_id
   where pr.parcela_id = p_parcela_id and pr.responsavel_id = p_responsavel_id
     and d.familia_id = v_familia and r.tipo = 'terceiro'
   for update of pr;
  if not found then raise exception 'Parcela de terceiro não encontrada.'; end if;

  if v_pr.valor_centavos - v_pr.recebido_centavos < p_valor then
    raise exception 'O valor (%) é maior que o que está em aberto nesta parcela (%).',
      (p_valor / 100.0)::numeric(12,2), ((v_pr.valor_centavos - v_pr.recebido_centavos) / 100.0)::numeric(12,2);
  end if;

  if v_pr.recebido_centavos + p_valor = v_pr.valor_centavos then
    update public.parcela_rateios set recebido_em = p_data
     where parcela_id = p_parcela_id and responsavel_id = p_responsavel_id;
  else
    update public.parcela_rateios set recebido_centavos = recebido_centavos + p_valor
     where parcela_id = p_parcela_id and responsavel_id = p_responsavel_id;
  end if;
end;
$$;

-- Recebe um valor de um terceiro e dá baixa nas parcelas em aberto, das compras mais antigas.
create or replace function public.receber_de_terceiro(p_responsavel_id uuid, p_valor bigint, p_data date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_familia uuid := public.minha_familia();
  v_tipo text;
  v_aberto bigint;
  v_restante bigint := p_valor;
  v_take bigint;
  v_qtd int := 0;
  r record;
begin
  if v_familia is null then raise exception 'Seu usuário não está vinculado a uma família.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if p_data is null then raise exception 'Informe a data do recebimento.'; end if;
  select tipo into v_tipo from public.responsaveis where id = p_responsavel_id and familia_id = v_familia;
  if v_tipo is null or v_tipo <> 'terceiro' then raise exception 'Escolha um responsável de terceiros.'; end if;

  select coalesce(sum(pr.valor_centavos - pr.recebido_centavos), 0) into v_aberto
    from public.parcela_rateios pr
    join public.parcelas p on p.id = pr.parcela_id
    join public.despesas d on d.id = p.despesa_id
   where pr.responsavel_id = p_responsavel_id and pr.recebido_em is null and d.familia_id = v_familia;
  if p_valor > v_aberto then
    raise exception 'O valor (%) é maior que o total em aberto deste terceiro (%).',
      (p_valor / 100.0)::numeric(12,2), (v_aberto / 100.0)::numeric(12,2);
  end if;

  for r in
    select pr.parcela_id, pr.valor_centavos, pr.recebido_centavos
      from public.parcela_rateios pr
      join public.parcelas p on p.id = pr.parcela_id
      join public.despesas d on d.id = p.despesa_id
     where pr.responsavel_id = p_responsavel_id and pr.recebido_em is null and d.familia_id = v_familia
     order by d.data, p.numero, pr.parcela_id
     for update of pr
  loop
    exit when v_restante = 0;
    v_take := least(r.valor_centavos - r.recebido_centavos, v_restante);
    if r.recebido_centavos + v_take = r.valor_centavos then
      update public.parcela_rateios set recebido_em = p_data
       where parcela_id = r.parcela_id and responsavel_id = p_responsavel_id;
    else
      update public.parcela_rateios set recebido_centavos = recebido_centavos + v_take
       where parcela_id = r.parcela_id and responsavel_id = p_responsavel_id;
    end if;
    v_restante := v_restante - v_take;
    v_qtd := v_qtd + 1;
  end loop;

  return jsonb_build_object('recebido', p_valor, 'parcelas', v_qtd);
end;
$$;

revoke execute on function public.receber_item(uuid, uuid, bigint, date), public.receber_de_terceiro(uuid, bigint, date) from anon, public;
grant execute on function public.receber_item(uuid, uuid, bigint, date), public.receber_de_terceiro(uuid, bigint, date) to authenticated;

-- ----- salvar_despesa: preserva o recebimento parcial ao editar -----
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
    select coalesce(jsonb_agg(jsonb_build_object('numero', p.numero, 'resp', pr.responsavel_id, 'em', pr.recebido_em, 'cent', pr.recebido_centavos)), '[]')
      into v_recebidos
      from public.parcelas p join public.parcela_rateios pr on pr.parcela_id = p.id
      where p.despesa_id = v_id and (pr.recebido_em is not null or pr.recebido_centavos > 0);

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
      insert into public.parcela_rateios (parcela_id, responsavel_id, valor_centavos, recebido_em, recebido_centavos)
      values (
        v_parcela_id, (v_rateio->>'responsavel_id')::uuid, (v_rateio->>'valor_centavos')::bigint,
        (select (x->>'em')::date from jsonb_array_elements(v_recebidos) x
          where (x->>'numero')::int = (v_parcela->>'numero')::int
            and (x->>'resp')::uuid = (v_rateio->>'responsavel_id')::uuid
          limit 1),
        -- Valor já recebido (parcial ou total), limitado ao novo valor do rateio.
        coalesce((select case when x->>'em' is not null then (v_rateio->>'valor_centavos')::bigint
                             else least(coalesce((x->>'cent')::bigint, 0), (v_rateio->>'valor_centavos')::bigint) end
                    from jsonb_array_elements(v_recebidos) x
                   where (x->>'numero')::int = (v_parcela->>'numero')::int
                     and (x->>'resp')::uuid = (v_rateio->>'responsavel_id')::uuid
                   limit 1), 0)
      );
    end loop;
  end loop;

  return jsonb_build_object('id', v_id, 'atualizado_em', v_agora, 'resultado', v_resultado);
end;
$$;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 12 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
