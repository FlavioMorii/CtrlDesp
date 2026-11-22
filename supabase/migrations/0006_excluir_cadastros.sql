-- 0006_excluir_cadastros.sql — exclusão de cadastros que ainda não foram usados em lançamentos.
--
-- Regra: um cadastro só pode ser excluído se nenhuma despesa o utiliza. Se já foi usado,
-- a exclusão é recusada com mensagem clara e o usuário pode apenas desativá-lo.
--   forma        → nenhuma despesa com a forma; as contas dela (também sem uso) são excluídas junto
--   conta        → nenhuma despesa com a conta
--   grupo        → nenhuma despesa no grupo; os subgrupos dele são excluídos junto
--   subgrupo     → nenhuma despesa no subgrupo
--   responsavel  → nenhuma divisão (rateio) com o responsável e não é o responsável padrão de ninguém

-- Quantos lançamentos usam cada cadastro da família (só os usados aparecem).
create or replace function public.uso_cadastros()
returns table (tipo text, id uuid, qtd bigint)
language sql
stable
security definer
set search_path = public
as $$
  with d as (select * from public.despesas where familia_id = public.minha_familia())
  select 'forma', forma_pagamento_id, count(*) from d group by forma_pagamento_id
  union all
  select 'conta', conta_id, count(*) from d where conta_id is not null group by conta_id
  union all
  select 'grupo', grupo_id, count(*) from d group by grupo_id
  union all
  select 'subgrupo', subgrupo_id, count(*) from d group by subgrupo_id
  union all
  select 'responsavel', dr.responsavel_id, count(*)
    from public.despesa_rateios dr join d on d.id = dr.despesa_id
    group by dr.responsavel_id
$$;

create or replace function public.excluir_cadastro(p_tipo text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_familia uuid := public.minha_familia();
  v_nome    text;
  v_qtd     bigint;
  v_perfil  text;
begin
  if v_familia is null then
    raise exception 'Seu usuário não está vinculado a uma família.';
  end if;

  if p_tipo = 'forma' then
    select nome into v_nome from public.formas_pagamento where id = p_id and familia_id = v_familia for update;
    if not found then raise exception 'Forma de pagamento não encontrada.'; end if;
    select count(*) into v_qtd from public.despesas
      where forma_pagamento_id = p_id
         or conta_id in (select id from public.contas where forma_pagamento_id = p_id);
    if v_qtd > 0 then
      raise exception 'A forma de pagamento "%" já foi usada em % lançamento(s) e não pode ser excluída. Você pode desativá-la.', v_nome, v_qtd;
    end if;
    delete from public.contas where forma_pagamento_id = p_id;
    delete from public.formas_pagamento where id = p_id;

  elsif p_tipo = 'conta' then
    select nome into v_nome from public.contas where id = p_id and familia_id = v_familia for update;
    if not found then raise exception 'Conta não encontrada.'; end if;
    select count(*) into v_qtd from public.despesas where conta_id = p_id;
    if v_qtd > 0 then
      raise exception 'A conta "%" já foi usada em % lançamento(s) e não pode ser excluída. Você pode desativá-la.', v_nome, v_qtd;
    end if;
    delete from public.contas where id = p_id;

  elsif p_tipo = 'grupo' then
    select nome into v_nome from public.grupos where id = p_id and familia_id = v_familia for update;
    if not found then raise exception 'Grupo não encontrado.'; end if;
    select count(*) into v_qtd from public.despesas
      where grupo_id = p_id or subgrupo_id in (select id from public.subgrupos where grupo_id = p_id);
    if v_qtd > 0 then
      raise exception 'O grupo "%" já foi usado em % lançamento(s) e não pode ser excluído. Você pode desativá-lo.', v_nome, v_qtd;
    end if;
    delete from public.grupos where id = p_id; -- subgrupos saem por cascata

  elsif p_tipo = 'subgrupo' then
    select s.nome into v_nome from public.subgrupos s join public.grupos g on g.id = s.grupo_id
      where s.id = p_id and g.familia_id = v_familia for update of s;
    if not found then raise exception 'Subgrupo não encontrado.'; end if;
    select count(*) into v_qtd from public.despesas where subgrupo_id = p_id;
    if v_qtd > 0 then
      raise exception 'O subgrupo "%" já foi usado em % lançamento(s) e não pode ser excluído. Você pode desativá-lo.', v_nome, v_qtd;
    end if;
    delete from public.subgrupos where id = p_id;

  elsif p_tipo = 'responsavel' then
    select nome into v_nome from public.responsaveis where id = p_id and familia_id = v_familia for update;
    if not found then raise exception 'Responsável não encontrado.'; end if;
    select count(distinct despesa_id) into v_qtd from (
      select despesa_id from public.despesa_rateios where responsavel_id = p_id
      union all
      select p.despesa_id from public.parcela_rateios pr join public.parcelas p on p.id = pr.parcela_id
        where pr.responsavel_id = p_id
    ) x;
    if v_qtd > 0 then
      raise exception 'O responsável "%" já foi usado em % lançamento(s) e não pode ser excluído. Você pode desativá-lo.', v_nome, v_qtd;
    end if;
    select string_agg(nome, ', ') into v_perfil from public.perfis where responsavel_padrao_id = p_id;
    if v_perfil is not null then
      raise exception '"%" é o responsável padrão de: %. Escolha outro responsável padrão antes de excluir.', v_nome, v_perfil;
    end if;
    delete from public.responsaveis where id = p_id;

  else
    raise exception 'Tipo de cadastro inválido.';
  end if;
end;
$$;

revoke execute on function public.uso_cadastros(), public.excluir_cadastro(text, uuid) from anon, public;
grant execute on function public.uso_cadastros(), public.excluir_cadastro(text, uuid) to authenticated;
