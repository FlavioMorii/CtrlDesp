-- 0009_nomes_unicos_outros.sql
--
-- 1) Nomes não podem se repetir (sem diferenciar maiúsculas, acentos não contam e espaços nas
--    pontas são ignorados):
--      grupo        → por família
--      subgrupo     → por grupo
--      forma        → por família
--      conta        → por forma de pagamento
--      responsável  → por família
-- 2) Todo grupo tem um subgrupo "Outros", criado automaticamente e que não pode ser
--    renomeado, desativado nem excluído enquanto o grupo existir.

-- ----- 1) Conferência de duplicatas já existentes ---------------------------------------
-- Se houver nomes repetidos, a migration para aqui e lista quais são, para corrigir antes.
do $$
declare
  v_lista text;
begin
  select string_agg(format('%s "%s" (%s vezes)', tabela, nome, qtd), '; ' order by tabela, nome)
    into v_lista
    from (
      select 'grupo' as tabela, min(nome) as nome, count(*) as qtd
        from public.grupos group by familia_id, lower(btrim(nome)) having count(*) > 1
      union all
      select 'subgrupo', min(nome), count(*)
        from public.subgrupos group by grupo_id, lower(btrim(nome)) having count(*) > 1
      union all
      select 'forma de pagamento', min(nome), count(*)
        from public.formas_pagamento group by familia_id, lower(btrim(nome)) having count(*) > 1
      union all
      select 'conta', min(nome), count(*)
        from public.contas group by forma_pagamento_id, lower(btrim(nome)) having count(*) > 1
      union all
      select 'responsável', min(nome), count(*)
        from public.responsaveis group by familia_id, lower(btrim(nome)) having count(*) > 1
    ) d;
  if v_lista is not null then
    raise exception 'Há nomes repetidos nos cadastros: %. Renomeie ou exclua os repetidos e rode esta migration de novo.', v_lista;
  end if;
end;
$$;

create unique index grupos_nome_unico      on public.grupos (familia_id, lower(btrim(nome)));
create unique index subgrupos_nome_unico   on public.subgrupos (grupo_id, lower(btrim(nome)));
create unique index formas_nome_unico      on public.formas_pagamento (familia_id, lower(btrim(nome)));
create unique index contas_nome_unico      on public.contas (forma_pagamento_id, lower(btrim(nome)));
create unique index responsaveis_nome_unico on public.responsaveis (familia_id, lower(btrim(nome)));

-- ----- 2) Subgrupo "Outros" obrigatório em cada grupo ----------------------------------
-- Cria "Outros" em todo grupo novo.
create or replace function public.grupos_criar_outros()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.subgrupos (grupo_id, nome, ativo) values (new.id, 'Outros', true) on conflict do nothing;
  return new;
end;
$$;

create trigger grupos_criar_outros
  after insert on public.grupos
  for each row execute function public.grupos_criar_outros();

-- Completa os grupos que já existem.
insert into public.subgrupos (grupo_id, nome, ativo)
select g.id, 'Outros', true
  from public.grupos g
 where not exists (
   select 1 from public.subgrupos s where s.grupo_id = g.id and lower(btrim(s.nome)) = 'outros'
 );

-- "Outros" não pode ser renomeado, desativado nem excluído enquanto o grupo existir.
-- (Ao excluir o grupo, os subgrupos saem em cascata: aí a exclusão é permitida.)
create or replace function public.subgrupos_outros_protegido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and lower(btrim(old.nome)) = 'outros' then
    if lower(btrim(new.nome)) <> 'outros' then
      raise exception 'O subgrupo "Outros" é obrigatório em cada grupo e não pode ser renomeado.';
    end if;
    if new.ativo is false then
      raise exception 'O subgrupo "Outros" é obrigatório em cada grupo e não pode ser desativado.';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if lower(btrim(old.nome)) = 'outros' and exists (select 1 from public.grupos where id = old.grupo_id) then
      raise exception 'O subgrupo "Outros" é obrigatório em cada grupo e não pode ser excluído.';
    end if;
    return old;
  end if;
  return new;
end;
$$;

create trigger subgrupos_outros_protegido
  before update or delete on public.subgrupos
  for each row execute function public.subgrupos_outros_protegido();

-- ----- Versão do banco -----------------------------------------------------------------
-- Toda migration nova termina recriando versao_banco() com o seu número (ver 0007).
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 9 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
