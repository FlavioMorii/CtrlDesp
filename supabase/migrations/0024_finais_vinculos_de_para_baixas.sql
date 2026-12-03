-- 0024_finais_vinculos_de_para_baixas.sql
--
-- • contas.finais_extras: outros finais do mesmo cartão (cartão reemitido com outro número, cartão virtual).
--   A conferência de fatura e a leitura de mensagens tratam esses finais como sendo do cartão.
-- • conferencias_vinculos: uma linha do extrato pode ser vinculada a mais de uma parcela do app
--   (ex.: compra dividida em partes, cada uma lançada como uma despesa). Cada parcela continua em um só vínculo.
-- • de_para_lojas: nome da loja como vem do banco (extrato/mensagem) → nome usado nos lançamentos.
--   É aprendido ao vincular na conferência e ao lançar a partir de uma sugestão com a loja alterada.
-- • recebimento_baixas: quanto cada recebimento baixou de cada parcela de terceiro. Permite alterar e excluir
--   recebimentos desfazendo exatamente as baixas. Recebimentos anteriores a esta migration não têm baixas
--   registradas: deles só se alteram a data e a descrição, e excluir apaga só o registro.
-- • A baixa automática de um valor recebido passa a seguir o vencimento das parcelas (data de pagamento da
--   parcela, como no cartão ou na forma de pagamento), e não a data da compra.

-- ----- Finais extras do cartão -----------------------------------------------------------
alter table public.contas add column if not exists finais_extras text[] not null default '{}';
alter table public.contas drop constraint if exists contas_finais_extras_formato;
alter table public.contas add constraint contas_finais_extras_formato
  check (array_to_string(finais_extras, ',') ~ '^(\d{4}(,\d{4})*)?$');

-- ----- Vínculo de uma linha do extrato com várias parcelas --------------------------------
alter table public.conferencias_vinculos drop constraint if exists conferencias_vinculos_familia_id_chave_extrato_key;
create index if not exists conferencias_vinculos_chave_idx on public.conferencias_vinculos (familia_id, chave_extrato);

-- ----- De-para de lojas ------------------------------------------------------------------
create table if not exists public.de_para_lojas (
  id            uuid primary key default gen_random_uuid(),
  familia_id    uuid not null default public.minha_familia() references public.familias (id),
  -- Texto do banco normalizado (minúsculas, sem acentos, só letras e números).
  chave         text not null check (length(chave) > 0),
  -- Texto original, para exibir.
  origem        text not null,
  loja          text not null check (length(trim(loja)) > 0),
  atualizado_em timestamptz not null default now(),
  unique (familia_id, chave)
);

alter table public.de_para_lojas enable row level security;

drop policy if exists de_para_lojas_familia on public.de_para_lojas;
create policy de_para_lojas_familia on public.de_para_lojas for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

grant select, insert, update, delete on public.de_para_lojas to authenticated;

-- ----- Baixas de cada recebimento --------------------------------------------------------
-- A parcela é identificada pela despesa e pelo número (salvar_despesa recria as parcelas ao editar).
create table if not exists public.recebimento_baixas (
  id              uuid primary key default gen_random_uuid(),
  recebimento_id  uuid not null references public.recebimentos (id) on delete cascade,
  despesa_id      uuid not null references public.despesas (id) on delete cascade,
  numero          int not null,
  responsavel_id  uuid not null references public.responsaveis (id) on delete cascade,
  valor_centavos  bigint not null check (valor_centavos > 0)
);
create index if not exists recebimento_baixas_rec_idx on public.recebimento_baixas (recebimento_id);

alter table public.recebimento_baixas enable row level security;

drop policy if exists recebimento_baixas_familia on public.recebimento_baixas;
create policy recebimento_baixas_familia on public.recebimento_baixas for select to authenticated
  using (exists (select 1 from public.recebimentos r where r.id = recebimento_id and r.familia_id = public.minha_familia()));

grant select on public.recebimento_baixas to authenticated;

-- Baixa um valor numa parcela de terceiro e registra a baixa no recebimento. Uso interno.
create or replace function public.recebimento_baixar_parcela(p_recebimento_id uuid, p_parcela_id uuid, p_responsavel_id uuid, p_valor bigint, p_data date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pr public.parcela_rateios%rowtype;
  v_despesa uuid;
  v_numero int;
begin
  select p.despesa_id, p.numero into v_despesa, v_numero from public.parcelas p where p.id = p_parcela_id;
  select pr.* into v_pr
    from public.parcela_rateios pr
    join public.parcelas p on p.id = pr.parcela_id
    join public.despesas d on d.id = p.despesa_id
    join public.responsaveis r on r.id = pr.responsavel_id
   where pr.parcela_id = p_parcela_id and pr.responsavel_id = p_responsavel_id
     and d.familia_id = public.minha_familia() and r.tipo = 'terceiro'
   for update of pr;
  if not found then raise exception 'Parcela de terceiro não encontrada.'; end if;
  if v_pr.recebido_em is not null or v_pr.valor_centavos - v_pr.recebido_centavos < p_valor then
    raise exception 'O valor (%) é maior que o que está em aberto nesta parcela (%).',
      (p_valor / 100.0)::numeric(12,2),
      ((case when v_pr.recebido_em is not null then 0 else v_pr.valor_centavos - v_pr.recebido_centavos end) / 100.0)::numeric(12,2);
  end if;

  if v_pr.recebido_centavos + p_valor = v_pr.valor_centavos then
    update public.parcela_rateios set recebido_em = p_data
     where parcela_id = p_parcela_id and responsavel_id = p_responsavel_id;
  else
    update public.parcela_rateios set recebido_centavos = recebido_centavos + p_valor
     where parcela_id = p_parcela_id and responsavel_id = p_responsavel_id;
  end if;

  insert into public.recebimento_baixas (recebimento_id, despesa_id, numero, responsavel_id, valor_centavos)
  values (p_recebimento_id, v_despesa, v_numero, p_responsavel_id, p_valor);
end;
$$;

-- Distribui um valor recebido pelas parcelas em aberto do terceiro, pela ordem de vencimento. Uso interno.
create or replace function public.recebimento_baixar_por_vencimento(p_recebimento_id uuid, p_responsavel_id uuid, p_valor bigint, p_data date)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_familia uuid := public.minha_familia();
  v_aberto bigint;
  v_restante bigint := p_valor;
  v_take bigint;
  v_qtd int := 0;
  r record;
begin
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
     order by p.data_desembolso, d.data, p.numero, pr.parcela_id
  loop
    exit when v_restante = 0;
    v_take := least(r.valor_centavos - r.recebido_centavos, v_restante);
    continue when v_take <= 0;
    perform public.recebimento_baixar_parcela(p_recebimento_id, r.parcela_id, p_responsavel_id, v_take, p_data);
    v_restante := v_restante - v_take;
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end;
$$;

-- Desfaz as baixas de um recebimento (devolve os valores às parcelas). Uso interno.
create or replace function public.recebimento_desfazer_baixas(p_recebimento_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  b record;
  v_pr public.parcela_rateios%rowtype;
  v_atual bigint;
  v_novo bigint;
  v_qtd int := 0;
begin
  for b in select * from public.recebimento_baixas where recebimento_id = p_recebimento_id loop
    select pr.* into v_pr
      from public.parcela_rateios pr
      join public.parcelas p on p.id = pr.parcela_id
     where p.despesa_id = b.despesa_id and p.numero = b.numero and pr.responsavel_id = b.responsavel_id
     for update of pr;
    if found then
      v_atual := case when v_pr.recebido_em is not null then v_pr.valor_centavos else v_pr.recebido_centavos end;
      v_novo := greatest(v_atual - b.valor_centavos, 0);
      -- Tirar recebido_em zera o valor recebido (gatilho da 0012); depois grava o que sobrou.
      if v_pr.recebido_em is not null then
        update public.parcela_rateios set recebido_em = null
         where parcela_id = v_pr.parcela_id and responsavel_id = v_pr.responsavel_id;
      end if;
      update public.parcela_rateios set recebido_centavos = v_novo
       where parcela_id = v_pr.parcela_id and responsavel_id = v_pr.responsavel_id;
      v_qtd := v_qtd + 1;
    end if;
  end loop;
  delete from public.recebimento_baixas where recebimento_id = p_recebimento_id;
  return v_qtd;
end;
$$;

revoke execute on function public.recebimento_baixar_parcela(uuid, uuid, uuid, bigint, date) from anon, public, authenticated;
revoke execute on function public.recebimento_baixar_por_vencimento(uuid, uuid, bigint, date) from anon, public, authenticated;
revoke execute on function public.recebimento_desfazer_baixas(uuid) from anon, public, authenticated;

-- Registra um recebimento de terceiro e dá baixa: numa parcela (p_parcela_id) ou pelas parcelas que vencem primeiro.
create or replace function public.registrar_recebimento(p_responsavel_id uuid, p_valor bigint, p_data date, p_descricao text, p_parcela_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_familia uuid := public.minha_familia();
  v_tipo text;
  v_id uuid;
  v_qtd int := 1;
begin
  if v_familia is null then raise exception 'Seu usuário não está vinculado a uma família.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if p_data is null then raise exception 'Informe a data do recebimento.'; end if;
  select tipo into v_tipo from public.responsaveis where id = p_responsavel_id and familia_id = v_familia;
  if v_tipo is null or v_tipo <> 'terceiro' then raise exception 'Escolha um responsável de terceiros.'; end if;

  insert into public.recebimentos (familia_id, criado_por, responsavel_id, valor_centavos, data, descricao, origem)
  values (v_familia, auth.uid(), p_responsavel_id, p_valor, p_data, nullif(trim(p_descricao), ''),
          case when p_parcela_id is null then 'terceiro' else 'parcela' end)
  returning id into v_id;

  if p_parcela_id is null then
    v_qtd := public.recebimento_baixar_por_vencimento(v_id, p_responsavel_id, p_valor, p_data);
  else
    perform public.recebimento_baixar_parcela(v_id, p_parcela_id, p_responsavel_id, p_valor, p_data);
  end if;
  return jsonb_build_object('id', v_id, 'parcelas', v_qtd);
end;
$$;

-- Altera valor, data e descrição de um recebimento: desfaz as baixas e baixa de novo com os dados novos.
create or replace function public.alterar_recebimento(p_id uuid, p_valor bigint, p_data date, p_descricao text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec public.recebimentos%rowtype;
  v_baixa public.recebimento_baixas%rowtype;
  v_parcela uuid;
  v_qtd int := 0;
begin
  if p_valor is null or p_valor <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if p_data is null then raise exception 'Informe a data do recebimento.'; end if;
  select * into v_rec from public.recebimentos where id = p_id and familia_id = public.minha_familia() for update;
  if not found then raise exception 'Recebimento não encontrado (talvez já tenha sido excluído).'; end if;

  select * into v_baixa from public.recebimento_baixas where recebimento_id = p_id limit 1;
  if not found then
    -- Registro anterior ao controle de baixas: não se sabe quais parcelas ele baixou.
    if p_valor <> v_rec.valor_centavos then
      raise exception 'Este recebimento é anterior ao controle de baixas: só dá para alterar a data e a descrição. Para mudar o valor, exclua-o, registre de novo e ajuste as parcelas marcadas à mão.';
    end if;
    update public.recebimentos set data = p_data, descricao = nullif(trim(p_descricao), '') where id = p_id;
    return jsonb_build_object('id', p_id, 'parcelas', 0, 'legado', true);
  end if;

  perform public.recebimento_desfazer_baixas(p_id);
  update public.recebimentos set valor_centavos = p_valor, data = p_data, descricao = nullif(trim(p_descricao), '') where id = p_id;

  if v_rec.origem = 'parcela' then
    select p.id into v_parcela from public.parcelas p where p.despesa_id = v_baixa.despesa_id and p.numero = v_baixa.numero;
    if v_parcela is null then raise exception 'A parcela deste recebimento não existe mais.'; end if;
    perform public.recebimento_baixar_parcela(p_id, v_parcela, v_rec.responsavel_id, p_valor, p_data);
    v_qtd := 1;
  else
    v_qtd := public.recebimento_baixar_por_vencimento(p_id, v_rec.responsavel_id, p_valor, p_data);
  end if;
  return jsonb_build_object('id', p_id, 'parcelas', v_qtd, 'legado', false);
end;
$$;

-- Exclui um recebimento e desfaz as baixas que ele fez.
create or replace function public.excluir_recebimento(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qtd int;
  v_legado boolean;
begin
  perform 1 from public.recebimentos where id = p_id and familia_id = public.minha_familia() for update;
  if not found then raise exception 'Recebimento não encontrado (talvez já tenha sido excluído).'; end if;
  v_legado := not exists (select 1 from public.recebimento_baixas where recebimento_id = p_id);
  v_qtd := public.recebimento_desfazer_baixas(p_id);
  delete from public.recebimentos where id = p_id;
  return jsonb_build_object('desfeitas', v_qtd, 'legado', v_legado);
end;
$$;

revoke execute on function public.registrar_recebimento(uuid, bigint, date, text, uuid) from anon, public;
revoke execute on function public.alterar_recebimento(uuid, bigint, date, text) from anon, public;
revoke execute on function public.excluir_recebimento(uuid) from anon, public;
grant execute on function public.registrar_recebimento(uuid, bigint, date, text, uuid) to authenticated;
grant execute on function public.alterar_recebimento(uuid, bigint, date, text) to authenticated;
grant execute on function public.excluir_recebimento(uuid) to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 24 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
