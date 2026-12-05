-- 0028_planos_por_compra.sql — plano de pagamento ligado a uma compra (não ao terceiro).
--
-- • planos_recebimento.compra_id: a compra coberta pelo plano (todas as partes: cartão + cashback). As parcelas dessa
--   compra saem da lista de A receber e são substituídas pelas parcelas mensais do plano.
-- • recebimentos.plano_id: pagamento que entra no plano. Não dá baixa em parcelas; abate o plano.
--   Planos antigos (compra_id nulo) continuam como antes, por terceiro.
-- • criar_plano_compra: cria o plano e leva para ele os pagamentos já registrados que a pessoa escolheu.
--   Esses pagamentos tinham dado baixa nas parcelas; a baixa é desfeita antes.

alter table public.planos_recebimento add column if not exists compra_id uuid;
alter table public.recebimentos add column if not exists plano_id uuid references public.planos_recebimento (id) on delete set null;
create index if not exists recebimentos_plano_idx on public.recebimentos (plano_id);

create or replace function public.criar_plano_compra(
  p_responsavel_id uuid,
  p_compra_id uuid,
  p_descricao text,
  p_valor bigint,
  p_parcelas int,
  p_primeira date,
  p_recebimentos uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_familia uuid := public.minha_familia();
  v_tipo text;
  v_id uuid;
  v_rec uuid;
begin
  if v_familia is null then raise exception 'Seu usuário não está vinculado a uma família.'; end if;
  select tipo into v_tipo from public.responsaveis where id = p_responsavel_id and familia_id = v_familia;
  if v_tipo is null or v_tipo <> 'terceiro' then raise exception 'Escolha um responsável de terceiros.'; end if;
  if p_valor is null or p_valor <= 0 then raise exception 'Informe o total do plano.'; end if;
  if p_parcelas is null or p_parcelas < 1 or p_parcelas > 120 then raise exception 'Informe de 1 a 120 parcelas.'; end if;
  if p_primeira is null then raise exception 'Informe a data da 1ª parcela.'; end if;
  if p_compra_id is null then raise exception 'Escolha a compra do plano.'; end if;
  if exists (select 1 from public.planos_recebimento where compra_id = p_compra_id and familia_id = v_familia) then
    raise exception 'Esta compra já tem um plano de pagamento.';
  end if;

  insert into public.planos_recebimento (responsavel_id, descricao, valor_total_centavos, parcelas, primeira_data, compra_id)
  values (p_responsavel_id, nullif(trim(p_descricao), ''), p_valor, p_parcelas, p_primeira, p_compra_id)
  returning id into v_id;

  foreach v_rec in array coalesce(p_recebimentos, '{}') loop
    perform 1 from public.recebimentos
     where id = v_rec and familia_id = v_familia and responsavel_id = p_responsavel_id and plano_id is null
     for update;
    if not found then raise exception 'Pagamento escolhido não encontrado ou já está em outro plano.'; end if;
    perform public.recebimento_desfazer_baixas(v_rec);
    update public.recebimentos set plano_id = v_id where id = v_rec;
  end loop;

  return v_id;
end;
$$;

revoke execute on function public.criar_plano_compra(uuid, uuid, text, bigint, int, date, uuid[]) from anon, public;
grant execute on function public.criar_plano_compra(uuid, uuid, text, bigint, int, date, uuid[]) to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 28 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
