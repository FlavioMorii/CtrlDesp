-- seed.sql — cria a família, vincula os usuários e carrega os grupos iniciais.
--
-- Como usar:
--   1. No painel do Supabase, crie os usuários em Authentication → Users → "Add user"
--      (e-mail e senha; marque "Auto Confirm User").
--   2. Edite abaixo o nome da família e a lista de usuários (e-mail + nome).
--   3. Rode este script no SQL Editor do Supabase. Ele pode ser executado de novo:
--      se a família já existir, ele só vincula usuários novos.

do $$
declare
  v_nome_familia text := 'Família';
  -- [e-mail, nome] de cada usuário criado no painel:
  v_usuarios text[][] := array[
    ['usuario1@exemplo.com', 'Eu'],
    ['usuario2@exemplo.com', 'Maria']
  ];
  v_familia uuid;
  v_user    uuid;
  v_resp    uuid;
  v_grupo   uuid;
  i int;
  g record;
begin
  select id into v_familia from public.familias where nome = v_nome_familia limit 1;

  if v_familia is null then
    insert into public.familias (nome) values (v_nome_familia) returning id into v_familia;

    -- Grupos e subgrupos iniciais (§3.4)
    for g in
      select * from (values
        ('Alimentação', array['Mercado', 'Restaurante', 'Delivery', 'Padaria']),
        ('Moradia',     array['Aluguel/Condomínio', 'Energia', 'Água', 'Internet', 'Manutenção']),
        ('Transporte',  array['Combustível', 'App/Táxi', 'Estacionamento', 'Manutenção', 'Seguro']),
        ('Saúde',       array['Farmácia', 'Consultas', 'Plano de Saúde', 'Exames']),
        ('Educação',    array['Mensalidade', 'Material', 'Cursos']),
        ('Lazer',       array['Viagem', 'Passeios', 'Assinaturas/Streaming']),
        ('Compras',     array['Vestuário', 'Eletrônicos', 'Casa']),
        ('Outros',      array['Diversos'])
      ) as t(nome, subs)
    loop
      insert into public.grupos (familia_id, nome) values (v_familia, g.nome) returning id into v_grupo;
      insert into public.subgrupos (grupo_id, nome) select v_grupo, unnest(g.subs);
    end loop;

    -- Formas de pagamento iniciais (editáveis no app) e a conta "Carteira" na forma Dinheiro.
    insert into public.formas_pagamento (familia_id, nome, tipo, exige_conta, ordem) values
      (v_familia, 'Crédito',  'credito', true,  1),
      (v_familia, 'Pix',      'avista',  true,  2),
      (v_familia, 'Débito',   'avista',  true,  3),
      (v_familia, 'Dinheiro', 'avista',  true,  4),
      (v_familia, 'Boleto',   'avista',  true,  5),
      (v_familia, 'Outro',    'avista',  false, 6);
    insert into public.contas (familia_id, forma_pagamento_id, nome)
      select v_familia, id, 'Carteira' from public.formas_pagamento
      where familia_id = v_familia and nome = 'Dinheiro';
  end if;

  for i in 1 .. array_length(v_usuarios, 1) loop
    select id into v_user from auth.users where lower(email) = lower(v_usuarios[i][1]);
    if v_user is null then
      raise notice 'Usuário % não encontrado em auth.users — crie-o no painel e rode o seed de novo.', v_usuarios[i][1];
      continue;
    end if;
    if exists (select 1 from public.perfis where id = v_user) then
      continue;
    end if;
    -- Cada usuário é o próprio responsável padrão (tipo "familia").
    insert into public.responsaveis (familia_id, nome, tipo)
      values (v_familia, v_usuarios[i][2], 'familia') returning id into v_resp;
    insert into public.perfis (id, familia_id, nome, responsavel_padrao_id)
      values (v_user, v_familia, v_usuarios[i][2], v_resp);
    raise notice 'Usuário % vinculado à família %.', v_usuarios[i][1], v_nome_familia;
  end loop;
end
$$;
