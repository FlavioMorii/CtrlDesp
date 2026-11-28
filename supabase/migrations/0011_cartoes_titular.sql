-- 0011_cartoes_titular.sql — cartões adicionais vinculados a um cartão titular.
--
-- Regras:
--   • Um cartão adicional aponta para um cartão titular da MESMA forma de pagamento.
--   • Só titulares podem receber adicionais: não há titular de titular, nem adicional de adicional.
--   • O adicional copia fechamento, vencimento e margem do titular, e essas datas acompanham o titular.
--     Assim a fatura de cada parcela continua calculada pelas mesmas regras de sempre.
--   • Um cartão que já tem adicionais não pode virar adicional, nem mudar de forma de pagamento.

alter table public.contas
  add column titular_id uuid references public.contas (id);

alter table public.contas
  add constraint contas_titular_nao_proprio check (titular_id is null or titular_id <> id);

create index contas_titular_idx on public.contas (titular_id);

-- Valida o vínculo e copia as datas do titular para o adicional.
-- O nome do gatilho vem antes de "contas_validar_trg" na ordem alfabética, então roda primeiro.
create or replace function public.contas_titular_sincronizar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_titular public.contas%rowtype;
begin
  if tg_op = 'UPDATE' and new.forma_pagamento_id <> old.forma_pagamento_id
     and exists (select 1 from public.contas where titular_id = new.id) then
    raise exception 'O cartão "%" tem cartões adicionais e não pode mudar de forma de pagamento.', new.nome;
  end if;

  if new.titular_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and exists (select 1 from public.contas where titular_id = new.id) then
    raise exception 'O cartão "%" tem cartões adicionais e não pode ser um adicional.', new.nome;
  end if;

  select * into v_titular from public.contas where id = new.titular_id;
  if not found or v_titular.familia_id <> new.familia_id then
    raise exception 'Cartão titular não encontrado.';
  end if;
  if v_titular.forma_pagamento_id <> new.forma_pagamento_id then
    raise exception 'O cartão titular "%" é de outra forma de pagamento.', v_titular.nome;
  end if;
  if v_titular.titular_id is not null then
    raise exception 'O cartão "%" já é adicional. Escolha o cartão titular.', v_titular.nome;
  end if;
  if v_titular.dia_fechamento is null or v_titular.dia_vencimento is null then
    raise exception 'O cartão titular "%" precisa ter fechamento e vencimento.', v_titular.nome;
  end if;

  new.dia_fechamento := v_titular.dia_fechamento;
  new.dia_vencimento := v_titular.dia_vencimento;
  new.margem_alerta_dias := v_titular.margem_alerta_dias;
  return new;
end;
$$;

create trigger contas_titular_sincronizar_trg
  before insert or update on public.contas
  for each row execute function public.contas_titular_sincronizar();

-- Quando o titular muda as datas, os adicionais acompanham.
create or replace function public.contas_titular_propagar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.titular_id is null
     and (new.dia_fechamento is distinct from old.dia_fechamento
          or new.dia_vencimento is distinct from old.dia_vencimento
          or new.margem_alerta_dias is distinct from old.margem_alerta_dias) then
    update public.contas
       set dia_fechamento = new.dia_fechamento,
           dia_vencimento = new.dia_vencimento,
           margem_alerta_dias = new.margem_alerta_dias
     where titular_id = new.id;
  end if;
  return new;
end;
$$;

create trigger contas_titular_propagar_trg
  after update on public.contas
  for each row execute function public.contas_titular_propagar();

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 11 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
