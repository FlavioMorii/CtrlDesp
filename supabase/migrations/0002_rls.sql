-- 0002_rls.sql — Row Level Security: cada usuário só acessa os dados da própria família.

alter table public.familias        enable row level security;
alter table public.perfis          enable row level security;
alter table public.contas          enable row level security;
alter table public.grupos          enable row level security;
alter table public.subgrupos       enable row level security;
alter table public.responsaveis    enable row level security;
alter table public.despesas        enable row level security;
alter table public.parcelas        enable row level security;
alter table public.despesa_rateios enable row level security;
alter table public.parcela_rateios enable row level security;

-- Nada é acessível sem login.
revoke all on all tables in schema public from anon;
revoke execute on function public.minha_familia() from anon, public;
grant execute on function public.minha_familia() to authenticated;

-- Permissões explícitas para usuários logados. Projetos novos do Supabase podem não conceder
-- acesso automático às tabelas novas; o RLS abaixo continua restringindo as linhas.
grant usage on schema public to authenticated;
grant select on
  public.familias, public.perfis, public.contas, public.grupos, public.subgrupos, public.responsaveis,
  public.despesas, public.parcelas, public.despesa_rateios, public.parcela_rateios
  to authenticated;
grant insert, update, delete on public.contas, public.grupos, public.subgrupos, public.responsaveis to authenticated;

-- Família e perfis: leitura; o perfil só pode alterar o próprio responsável padrão / nome.
create policy familias_sel on public.familias for select to authenticated
  using (id = public.minha_familia());

create policy perfis_sel on public.perfis for select to authenticated
  using (familia_id = public.minha_familia());
create policy perfis_upd on public.perfis for update to authenticated
  using (id = auth.uid()) with check (familia_id = public.minha_familia());
revoke insert, update, delete on public.perfis from authenticated;
grant update (nome, responsavel_padrao_id) on public.perfis to authenticated;
revoke insert, update, delete on public.familias from authenticated;

-- Cadastros: CRUD completo dentro da família.
create policy contas_all on public.contas for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

create policy grupos_all on public.grupos for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

create policy subgrupos_all on public.subgrupos for all to authenticated
  using (exists (select 1 from public.grupos g where g.id = grupo_id and g.familia_id = public.minha_familia()))
  with check (exists (select 1 from public.grupos g where g.id = grupo_id and g.familia_id = public.minha_familia()));

create policy responsaveis_all on public.responsaveis for all to authenticated
  using (familia_id = public.minha_familia())
  with check (familia_id = public.minha_familia());

-- Despesas, parcelas e rateios: leitura direta; gravação apenas pelas funções
-- `salvar_despesa` / `excluir_despesa` (0003), que validam tudo numa transação.
create policy despesas_sel on public.despesas for select to authenticated
  using (familia_id = public.minha_familia());

create policy parcelas_sel on public.parcelas for select to authenticated
  using (exists (select 1 from public.despesas d where d.id = despesa_id and d.familia_id = public.minha_familia()));

create policy despesa_rateios_sel on public.despesa_rateios for select to authenticated
  using (exists (select 1 from public.despesas d where d.id = despesa_id and d.familia_id = public.minha_familia()));

create policy parcela_rateios_sel on public.parcela_rateios for select to authenticated
  using (exists (
    select 1 from public.parcelas p join public.despesas d on d.id = p.despesa_id
    where p.id = parcela_id and d.familia_id = public.minha_familia()));

-- Marcar/desmarcar "recebido" é a única alteração direta permitida em parcela_rateios.
create policy parcela_rateios_upd on public.parcela_rateios for update to authenticated
  using (exists (
    select 1 from public.parcelas p join public.despesas d on d.id = p.despesa_id
    where p.id = parcela_id and d.familia_id = public.minha_familia()));

revoke insert, update, delete on public.despesas, public.parcelas, public.despesa_rateios, public.parcela_rateios from authenticated;
grant update (recebido_em) on public.parcela_rateios to authenticated;
