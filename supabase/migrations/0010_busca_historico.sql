-- 0010_busca_historico.sql — busca por termos na descrição e na loja, em todo o histórico.
--
-- Não depende de extensões: os acentos são removidos com translate(), e a comparação é feita
-- em minúsculas. Cada termo digitado precisa aparecer na loja ou na descrição (em qualquer ordem).

-- Texto normalizado para comparação: minúsculas, sem acentos (ç e ñ incluídos), espaços simples.
create or replace function public.texto_busca(t text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(
           translate(lower(coalesce(t, '')),
                     'áàâãäéèêëíìîïóòôõöúùûüçñ',
                     'aaaaaeeeeiiiiooooouuuucn'),
           '\s+', ' ', 'g'))
$$;

-- Despesas da família cujo texto (loja + descrição) contém todos os termos, num período opcional.
-- Devolve uma linha por compra (não por parcela), da mais recente para a mais antiga.
create or replace function public.buscar_despesas(
  p_termos text[],
  p_ini date default null,
  p_fim date default null,
  p_limite int default 200
)
returns table (
  id uuid,
  data date,
  valor_centavos bigint,
  loja text,
  descricao text,
  qtd_parcelas int,
  forma_pagamento_id uuid,
  conta_id uuid,
  grupo_id uuid,
  subgrupo_id uuid,
  atualizado_em timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  select d.id, d.data, d.valor_centavos, d.loja, d.descricao, d.qtd_parcelas,
         d.forma_pagamento_id, d.conta_id, d.grupo_id, d.subgrupo_id, d.atualizado_em
    from public.despesas d
    cross join lateral (
      select public.texto_busca(coalesce(d.loja, '') || ' ' || coalesce(d.descricao, '')) as texto
    ) x
   where d.familia_id = public.minha_familia()
     and (p_ini is null or d.data >= p_ini)
     and (p_fim is null or d.data <= p_fim)
     and not exists (
       select 1 from unnest(coalesce(p_termos, array[]::text[])) as tm
        where position(public.texto_busca(tm) in x.texto) = 0
     )
   order by d.data desc, d.criado_em desc
   limit least(greatest(coalesce(p_limite, 200), 1), 500)
$$;

revoke execute on function public.texto_busca(text) from anon, public;
revoke execute on function public.buscar_despesas(text[], date, date, int) from anon, public;
grant execute on function public.texto_busca(text) to authenticated;
grant execute on function public.buscar_despesas(text[], date, date, int) to authenticated;

-- ----- Versão do banco -----------------------------------------------------------------
create or replace function public.versao_banco()
returns int
language sql
immutable
as $$ select 10 $$;

revoke execute on function public.versao_banco() from anon, public;
grant execute on function public.versao_banco() to authenticated;

notify pgrst, 'reload schema';
