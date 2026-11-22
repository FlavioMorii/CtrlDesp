-- 0003_salvar_despesa.sql — gravação transacional e idempotente de despesas.
--
-- Payload (jsonb):
-- {
--   "id": uuid,                         -- gerado no aparelho
--   "atualizado_em_esperado": ts|null,  -- null = criação; preenchido = edição (bloqueio otimista)
--   "data": "AAAA-MM-DD", "valor_centavos": int, "forma_pagamento": text,
--   "conta_id": uuid|null, "grupo_id": uuid, "subgrupo_id": uuid,
--   "loja": text|null, "descricao": text|null, "qtd_parcelas": int,
--   "primeira_fatura": "AAAA-MM-01"|null, "fatura_confirmada": bool, "fatura_alterada_manual": bool,
--   "rateios": [{"responsavel_id": uuid, "valor_centavos": int}],
--   "parcelas": [{"numero": int, "valor_centavos": int, "data_competencia": date,
--                 "data_desembolso": date, "mes_fatura": date|null,
--                 "rateios": [{"responsavel_id": uuid, "valor_centavos": int}]}]
-- }
-- Retorno: {"id", "atualizado_em", "resultado": "criada" | "atualizada" | "ja_existia"}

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
  v_forma        text;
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
  v_forma       := payload->>'forma_pagamento';
  v_conta_id    := nullif(payload->>'conta_id', '')::uuid;
  v_grupo_id    := nullif(payload->>'grupo_id', '')::uuid;
  v_subgrupo_id := nullif(payload->>'subgrupo_id', '')::uuid;
  v_qtd         := coalesce((payload->>'qtd_parcelas')::int, 1);
  v_primeira    := nullif(payload->>'primeira_fatura', '')::date;

  if v_data is null then raise exception 'Informe a data.'; end if;
  if v_valor is null or v_valor <= 0 then raise exception 'O valor deve ser maior que zero.'; end if;
  if v_forma is null or v_forma not in ('dinheiro', 'pix', 'debito', 'credito', 'boleto', 'outro') then
    raise exception 'Forma de pagamento inválida.';
  end if;

  -- ----- Conta x forma de pagamento ----------------------------------------
  if v_conta_id is null then
    if v_forma <> 'outro' then
      raise exception 'Escolha a conta para a forma de pagamento "%".', v_forma;
    end if;
  else
    select * into v_conta from public.contas where id = v_conta_id and familia_id = v_familia;
    if not found then raise exception 'Conta não encontrada.'; end if;
    if not v_conta.ativa and not (v_existe and v_existente.conta_id = v_conta_id) then
      raise exception 'A conta "%" está inativa. Escolha outra conta.', v_conta.nome;
    end if;
    if (v_forma = 'credito' and v_conta.tipo <> 'cartao_credito')
       or (v_forma in ('pix', 'debito', 'boleto') and v_conta.tipo <> 'banco')
       or (v_forma = 'dinheiro' and v_conta.tipo <> 'dinheiro') then
      raise exception 'A conta "%" não é compatível com a forma de pagamento "%".', v_conta.nome, v_forma;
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
  if v_forma = 'credito' then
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
    if v_forma = 'credito' then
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
      data = v_data, valor_centavos = v_valor, forma_pagamento = v_forma, conta_id = v_conta_id,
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
      id, familia_id, usuario_id, data, valor_centavos, forma_pagamento, conta_id, grupo_id, subgrupo_id,
      loja, descricao, qtd_parcelas, primeira_fatura, fatura_confirmada, fatura_alterada_manual,
      criado_em, atualizado_em
    ) values (
      v_id, v_familia, auth.uid(), v_data, v_valor, v_forma, v_conta_id, v_grupo_id, v_subgrupo_id,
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

-- Exclusão com o mesmo bloqueio otimista.
create or replace function public.excluir_despesa(p_id uuid, p_atualizado_em timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_atual timestamptz;
begin
  select atualizado_em into v_atual from public.despesas
   where id = p_id and familia_id = public.minha_familia() for update;
  if not found then
    raise exception 'Despesa não encontrada (talvez já tenha sido excluída).';
  end if;
  if v_atual <> p_atualizado_em then
    raise exception 'Esta despesa foi alterada por outro usuário. Recarregue e revise.';
  end if;
  delete from public.despesas where id = p_id;
end;
$$;

-- Lojas já usadas (autocomplete).
create or replace function public.lojas_usadas()
returns setof text
language sql
stable
security invoker
set search_path = public
as $$
  select loja from public.despesas
   where loja is not null and familia_id = public.minha_familia()
   group by loja order by max(data) desc limit 500
$$;

revoke execute on function public.salvar_despesa(jsonb) from anon, public;
revoke execute on function public.excluir_despesa(uuid, timestamptz) from anon, public;
revoke execute on function public.lojas_usadas() from anon, public;
grant execute on function public.salvar_despesa(jsonb) to authenticated;
grant execute on function public.excluir_despesa(uuid, timestamptz) to authenticated;
grant execute on function public.lojas_usadas() to authenticated;
