# Especificação: App de Controle de Despesas Familiar

**Versão:** 1.2 (25/11/2026) — nomes únicos nos cadastros e subgrupo "Outros" obrigatório (§3.4); divisão da compra por grupo/subgrupo (§4); busca no histórico (§7.1). Histórico completo no §15.
**Status:** MVP implementado.
**Público deste documento:** o dono do projeto e qualquer desenvolvedor ou IA que vá implementar o app. O documento é autocontido: não depende do histórico da conversa.

---

## 1. Objetivo

App de uso pessoal/familiar para:
1. **Lançar despesas rapidamente** no celular, informando data, valor, forma de pagamento, conta, grupo e subgrupo, e opcionalmente loja, descrição, parcelas e divisão com terceiros.
2. **Controlar compras parceladas no cartão de crédito**, respeitando o fechamento e o vencimento de cada cartão, para saber quanto cai em cada fatura.
3. Ver os gastos por **data da compra** (competência) e por **data do desembolso** (pagamento da fatura).
4. Separar a parte de **terceiros** que vão reembolsar, para que "meus gastos" fiquem corretos e a fatura continue mostrando o valor cheio.
5. Consultar, editar e (numa fase futura) gerar relatórios no **Windows**.

**Usuários:** 2 ou 3 pessoas da mesma família, que compartilham todos os dados.

**Plataformas:** Android, iOS e Windows.

---

## 2. Decisões de arquitetura

| Tema | Decisão | Motivo |
|---|---|---|
| Tipo de app | **PWA** (Progressive Web App) | Um único código; instala na tela inicial do Android e do iOS (Safari → "Adicionar à Tela de Início"); no Windows roda no navegador. Sem loja, sem taxa Apple (US$ 99/ano), sem Mac. |
| Futuro nativo (opcional) | Empacotar o mesmo código com **Capacitor** | Evita reescrever o app se um dia quiser publicá-lo nas lojas. |
| Backend | **Supabase** (PostgreSQL, Auth, RLS) | Banco relacional, ideal para parcelas, faturas e relatórios em SQL; login pronto; plano gratuito. |
| Offline | **Simples**: só a *criação* de despesas funciona offline | Garante que nenhum gasto seja esquecido sem conexão. Edição e exclusão exigem conexão. |
| Conflitos | Não há resolução automática: o erro é mostrado e o usuário corrige e reenvia | É simples e previsível para 2 ou 3 usuários. |
| Valores monetários | **Inteiros em centavos** (`bigint`), nunca float | Evita erros de arredondamento. |

### Stack
- **Frontend:** Vite, React 18, TypeScript, Tailwind CSS, React Router, `vite-plugin-pwa`.
- **Dados no cliente:**
  - `@supabase/supabase-js`;
  - TanStack Query (cache e busca);
  - **Dexie** (IndexedDB), para a fila offline e o cache dos cadastros.
- **Testes:** Vitest, obrigatório para a lógica de parcelas, faturas e rateio.
- **Hospedagem:** Vercel ou Netlify (gratuito); Supabase no plano gratuito.
- **Ambiente de desenvolvimento:** devcontainer com Node 22. O container atual é Python, então é preciso adicionar a feature `ghcr.io/devcontainers/features/node:1`.

---

## 3. Cadastros

**Desativar x excluir** (vale para formas de pagamento, contas, grupos, subgrupos e responsáveis):
- **Desativar** esconde o item do lançamento, mas ele continua no histórico. Está sempre disponível.
- **Excluir** apaga o item definitivamente e **só é permitido se ele nunca foi usado em um lançamento**. Se já foi usado, a tela mostra em quantos lançamentos e oferece apenas desativar. O banco faz a verificação final (função `excluir_cadastro`).
- Excluir uma forma exclui também as contas dela; excluir um grupo exclui também os subgrupos. Nos dois casos, só se nenhum deles tiver sido usado.
- Um responsável que é o responsável padrão de algum usuário não pode ser excluído.

### 3.1 Usuários e Família
- Login por e-mail e senha (Supabase Auth).
- Os usuários são criados no painel do Supabase e vinculados a uma **família** por um script de seed.
- Todos da família veem e editam todos os dados.
- Cada despesa registra **quem lançou** (`usuario_id`).

### 3.2 Formas de pagamento
Cadastro editável pela família (tela "Formas de pagamento e contas").

| Campo | Regra |
|---|---|
| Nome | Livre. Ex.: "Crédito", "Pix", "Vale-refeição" |
| Sigla | Opcional, até 3 caracteres (gravada em maiúsculas). Ex.: "PIX" |
| Tipo | `credito` (parcelável, com fatura; as contas são cartões) ou `avista` (desembolso na data da compra) |
| Conta obrigatória | Se a despesa precisa informar uma conta. Sempre sim no crédito |
| Ordem | Ordem dos botões no lançamento |
| Ativa | Formas inativas somem do formulário, mas continuam no histórico |

- O tipo não pode mudar depois que a forma tem contas ou despesas.
- Formas iniciais (seed): **Crédito** (crédito), **Pix, Débito, Dinheiro, Boleto** (à vista, conta obrigatória) e **Outro** (à vista, conta opcional).

### 3.3 Contas (cadastro filho da forma de pagamento)
Representam onde o dinheiro sai. **Cada conta pertence a uma única forma de pagamento**, e o lançamento só mostra as contas da forma escolhida. Uma mesma conta bancária usada em Pix e Débito é cadastrada uma vez em cada forma.

| Campo | Regra |
|---|---|
| Forma de pagamento | Obrigatória; não muda depois que a conta tem despesas |
| Nome | Livre. Ex.: "Cartão Master", "Banco BB", "Carteira" |
| Sigla | Opcional, até 3 caracteres. Ex.: "MC", "BB" |
| Dia de fechamento | Obrigatório nas formas de crédito (1 a 31) |
| Dia de vencimento | Obrigatório nas formas de crédito (1 a 31) |
| Margem de alerta (dias) | Só crédito; padrão **3** (ver §5.3) |
| Ativa | Contas inativas somem do formulário, mas continuam no histórico |

### 3.4 Grupos e Subgrupos de despesa
- Dois níveis: **Grupo** › **Subgrupo**. Ex.: Alimentação › Mercado; Transporte › Combustível.
- O grupo pode ter uma **sigla** opcional de até 3 caracteres (ex.: "ALI").
- Ambos são obrigatórios na despesa, e o subgrupo é filtrado pelo grupo.
- **Nomes únicos:** não existem dois grupos com o mesmo nome na família, nem dois subgrupos com o mesmo nome no grupo. A comparação ignora maiúsculas e espaços nas pontas. O mesmo vale para formas de pagamento (na família), contas (na forma) e responsáveis (na família).
- **"Outros" obrigatório:** todo grupo tem um subgrupo "Outros", criado automaticamente. Ele não pode ser renomeado, desativado nem excluído enquanto o grupo existir (excluir o grupo inteiro é permitido). Nas listas e nas opções de lançamento, "Outros" aparece sempre por último.
- O sistema começa com uma lista inicial editável, carregada pelo seed:
  - Alimentação: Mercado, Restaurante, Delivery, Padaria
  - Moradia: Aluguel/Condomínio, Energia, Água, Internet, Manutenção
  - Transporte: Combustível, App/Táxi, Estacionamento, Manutenção, Seguro
  - Saúde: Farmácia, Consultas, Plano de Saúde, Exames
  - Educação: Mensalidade, Material, Cursos
  - Lazer: Viagem, Passeios, Assinaturas/Streaming
  - Compras: Vestuário, Eletrônicos, Casa
  - Outros: Diversos

### 3.5 Responsáveis
Indicam **de quem é** o gasto, que pode ser diferente de quem pagou.

| Campo | Regra |
|---|---|
| Nome | Ex.: "Eu", "Maria", "João (irmão)" |
| Tipo | `familia` (o gasto é "nosso") ou `terceiro` (vai reembolsar) |
| Ativo | Como em contas |

- Cada usuário tem um **responsável padrão**, normalmente ele mesmo.

---

## 4. Lançamento de despesa

A tela inicial do app tem foco em **rapidez**, com a meta de menos de 5 segundos para um gasto simples.

| Campo | Obrigatório | Comportamento |
|---|---|---|
| Data | Sim | Padrão: hoje |
| Valor | Sim | Teclado numérico abre automaticamente |
| Forma de pagamento | Sim | Pré-selecionada com a última usada |
| Conta | Se a forma exigir (§3.2) | Só as contas da forma (§3.3); pré-selecionada com a última usada para aquela forma |
| Loja | Não | Mesma para toda a compra. Autocomplete com as lojas já usadas. Fica antes dos grupos |
| Grupo | Sim | |
| Subgrupo | Sim | Filtrado pelo grupo |
| Nº de parcelas | Só em formas de crédito | Padrão: 1 |
| 1ª parcela (fatura) | Só em formas de crédito | Calculada automaticamente, com alerta perto do fechamento (§5.3) |
| Descrição | Não | Texto livre. Numa compra dividida por grupo, cada parte tem a sua |
| Dividir | Não | Seção expansível (§6) |
| Dividir por grupo/subgrupo | Não | Só em lançamento novo (§4.1) |

- **Valor com centavos:** ao sair do campo, um valor só com inteiros ganha ",00" ("250" vira "250,00"). Enquanto se digita, nada muda.

- **Nomes ou siglas:** uma chave "Nomes | Siglas" no lançamento troca o texto dos botões de forma, conta e grupo. Itens sem sigla mostram o nome. A escolha fica salva no aparelho, e a chave só aparece se algum item tiver sigla.
- Depois de salvar, o formulário é limpo (mantendo forma e conta) e mostra o aviso "Salvo" ou "Salvo offline".

### 4.1 Dividir a compra por grupo/subgrupo
- Útil quando uma compra mistura grupos diferentes (ex.: mercado com um item de limpeza).
- Ao ligar a opção, a compra vira partes. Cada parte tem valor (em R$ ou em % do total), grupo, subgrupo, descrição e divisão com responsáveis (§6) próprios.
- As partes precisam somar exatamente o valor total. O saldo que falta aparece em R$ e em %, e ao entrar numa parte vazia ela já vem com o saldo.
- Forma de pagamento, conta, data, loja e parcelas são da compra e valem para todas as partes.
- Cada parte é salva como uma despesa separada (o banco não guarda o vínculo entre elas). Editar ou excluir uma parte não afeta as outras.
- Só existe no lançamento novo. Na edição e em Pendências, a despesa continua sendo uma só.

---

## 5. Regras de parcelas e faturas

### 5.1 Geração de parcelas
- **Toda despesa gera parcelas** gravadas no banco. Uma compra à vista gera 1 parcela.
- O valor é dividido em centavos, e **a sobra vai para a 1ª parcela**. Exemplo: R$ 100,00 em 3x = 33,34 + 33,33 + 33,33.
- **Datas de cada parcela:**
  - `data_competencia`: a data da compra, em todas as parcelas.
  - **Crédito:**
    - `mes_fatura`: a parcela 1 cai em `primeira_fatura` e a parcela *n* cai em `primeira_fatura + (n−1) meses`;
    - `data_desembolso`: o dia de vencimento do cartão no mês da fatura.
  - **Demais formas:** `data_desembolso` é a data da compra, e `mes_fatura` fica nulo.

### 5.2 Cálculo automático da 1ª fatura (Crédito)
- Seja *F* o dia de fechamento do cartão e *D* a data da compra:
  - se o dia de *D* for **menor que F**, a compra entra na fatura que fecha em F daquele mês;
  - se for **maior ou igual a F**, entra na fatura que fecha no mês seguinte.
- **Vencimento:** é o próximo dia de vencimento *depois* do fechamento correspondente. Se o dia de vencimento for menor que o de fechamento, o vencimento cai no mês seguinte ao fechamento.
- **Mês de referência:** a fatura é identificada pelo **mês do vencimento**. Ex.: fatura "jan/27" vence em 10/01/2027.
- **Dia inexistente:** se o dia não existir no mês (ex.: 31 em fevereiro), usa-se o **último dia do mês**.
- **Fins de semana e feriados:** não são tratados no MVP.
- **Implementação:** essa regra fica numa **única função** de `src/lib/parcelas.ts`, para facilitar ajustes.

### 5.3 Compras próximas ao fechamento: alerta e confirmação
O fechamento real costuma variar 1 ou 2 dias de um mês para outro, então o cálculo é só uma **sugestão** perto do fechamento.

- O formulário sempre mostra a **1ª parcela prevista**. Ex.: "1ª parcela: fatura de jan/27, vence em 10/01/2027". O texto se atualiza ao mudar a data, o cartão ou as parcelas.
- **Quando a compra está a até N dias do fechamento, antes ou depois** (N = margem do cartão, padrão 3; a conta considera a virada de mês):
  - o campo fica **destacado em amarelo/laranja**, com o aviso: *"Compra próxima ao fechamento (dia X). Confirme a fatura da 1ª parcela."*;
  - aparecem duas opções: **[Fatura do mês calculado (vence dd/mm)]** e **[Fatura do mês seguinte/anterior (vence dd/mm)]**, com a calculada pré-marcada;
  - **o Salvar só fica habilitado depois que o usuário toca numa das opções.**
- **Fora da margem:** cor normal, sem confirmação. Ainda assim é possível tocar no texto para trocar a fatura, como exceção.
- **O que é gravado na despesa:**
  - `primeira_fatura` (1º dia do mês da fatura);
  - `fatura_confirmada` (boolean);
  - `fatura_alterada_manual` (true se a escolha for diferente da calculada).
- **Na listagem:**
  - um ícone marca as despesas com fatura alterada manualmente;
  - um filtro "próximas ao fechamento" ajuda a conferir com a fatura real.
- **Na edição:** a escolha pode ser refeita, e as parcelas são recalculadas.

---

## 6. Responsável e divisão com terceiros

### 6.1 Regra
- Por padrão, a despesa fica 100% com o responsável padrão do usuário.
- A seção **"Dividir"** permite:
  - adicionar um ou mais responsáveis, informando **valor (R$) ou percentual**;
  - o restante fica com o responsável padrão;
  - **validação:** a soma da divisão deve ser exatamente igual ao valor total.
- **Parcelas:** numa compra parcelada, a divisão é aplicada **proporcionalmente em cada parcela**, com a sobra de centavos na 1ª.
  - Exemplo: R$ 300,00 em 3x, com R$ 100,00 do terceiro João. Cada parcela de 100,00 fica com 66,67 seus + 33,33 do João.
  - Os ajustes garantem que a soma de cada responsável em todas as parcelas é exatamente o valor informado para ele.

### 6.2 Visões
| Visão | O que soma |
|---|---|
| **Meus gastos** (padrão nos totais de consumo) | Só a parte dos responsáveis `familia` |
| **Fatura do cartão / Desembolso** | O **valor cheio** cobrado pelo banco, com o detalhamento por responsável. Ex.: "Fatura Master jan/27: R$ 2.450,00, sendo seus 2.150,00 e a receber de João 300,00" |
| **Filtro por responsável** | Disponível em qualquer visão |

### 6.3 A receber de terceiros
- Uma tela lista o saldo de cada terceiro, agrupado por mês ou fatura.
- A parte de cada parcela pode ser marcada como **recebida** (com a data); a ação pode ser desfeita.
- O saldo considera apenas os itens não recebidos.

---

## 7. Listagem e edição
- Lista de despesas por mês com alternância:
  - **Competência:** pela data da compra;
  - **Desembolso:** pela data de pagamento, agrupado por fatura no caso do cartão.
- **Filtros:** responsável, quem lançou, conta, forma, grupo/subgrupo, loja, "próximas ao fechamento" e busca por palavras na descrição.
- **Excluir** uma despesa direto na linha da listagem (exige conexão, pede confirmação e remove todas as parcelas).
- O total do período aparece de acordo com a visão escolhida ("Meus gastos" ou valor cheio).
- Editar ou excluir uma despesa (**apenas online**) recalcula as parcelas e os rateios. Partes de terceiros já marcadas como recebidas geram um aviso antes de alterar.

### 7.1 Busca no histórico
- Tela **Buscar no histórico** (botão na listagem de despesas, rota `/buscar`).
- Busca palavras na **loja** e na **descrição**, em todos os anos ou num período opcional (De/Até). Todas as palavras precisam aparecer, em qualquer ordem, sem diferenciar maiúsculas nem acentos.
- Resultado: uma linha por compra, da mais recente para a mais antiga, com a primeira e a última vez em que aparece e o total. Toque numa compra para editar.
- Limite de 200 resultados (os mais recentes). A busca exige conexão.
- Implementada no banco pela função `buscar_despesas` (migration 0010).

---

## 8. Modo offline e pendências

1. Os **cadastros** (contas, grupos, subgrupos, responsáveis) ficam em cache local (IndexedDB) e são atualizados a cada abertura com conexão.
2. Cada lançamento novo é gravado **primeiro localmente** com um **UUID gerado no aparelho** e status `pendente`. Parcelas, rateios e a escolha de fatura são calculados no aparelho.
3. **Sincronização:** acontece automaticamente ao abrir o app, quando a conexão volta (evento `online`) e por um botão manual.
4. **Envio sem duplicatas:** a função de salvar aceita reenvio do mesmo UUID sem duplicar (é **idempotente**).
5. **Se o envio falhar** (validação, conta inativa, conflito, etc.):
   - o item fica com status `erro`, guardando a **mensagem legível**;
   - ele aparece na tela **Pendências**, onde pode ser **editado e reenviado** ou **descartado**.
6. Um **contador de pendências** e erros fica visível no topo do app.
7. **Conflito em edição online:** a edição envia o `atualizado_em` conhecido. Se a despesa foi alterada por outra pessoa, a edição é recusada com a mensagem "Esta despesa foi alterada por outro usuário. Recarregue e revise."

---

## 9. Modelo de dados (PostgreSQL / Supabase)

```
familias          (id uuid pk, nome text)
perfis            (id uuid pk = auth.users.id, familia_id fk, nome text,
                   responsavel_padrao_id fk responsaveis)
formas_pagamento  (id uuid pk, familia_id fk, nome text,
                   tipo text check in ('credito','avista'),
                   exige_conta bool default true, ordem int, ativo bool)
contas            (id uuid pk, familia_id fk, forma_pagamento_id fk, nome text,
                   dia_fechamento int null, dia_vencimento int null,
                   margem_alerta_dias int default 3, ativa bool default true)
grupos            (id uuid pk, familia_id fk, nome text, ativo bool)
subgrupos         (id uuid pk, grupo_id fk, nome text, ativo bool)
responsaveis      (id uuid pk, familia_id fk, nome text,
                   tipo text check in ('familia','terceiro'), ativo bool)
despesas          (id uuid pk  -- gerado no cliente
                   familia_id fk, usuario_id fk perfis,
                   data date, valor_centavos bigint > 0,
                   forma_pagamento_id fk formas_pagamento,
                   conta_id fk null, grupo_id fk, subgrupo_id fk,
                   loja text null, descricao text null,
                   qtd_parcelas int default 1,
                   primeira_fatura date null,
                   fatura_confirmada bool default false,
                   fatura_alterada_manual bool default false,
                   criado_em timestamptz, atualizado_em timestamptz)
parcelas          (id uuid pk, despesa_id fk on delete cascade, numero int,
                   valor_centavos bigint, data_competencia date,
                   data_desembolso date, mes_fatura date null)
despesa_rateios   (despesa_id fk, responsavel_id fk, valor_centavos bigint,
                   pk(despesa_id, responsavel_id))
parcela_rateios   (parcela_id fk on delete cascade, responsavel_id fk,
                   valor_centavos bigint, recebido_em date null,
                   pk(parcela_id, responsavel_id))
```

### Regras no banco
- **RLS** em todas as tabelas: o acesso só é permitido quando `familia_id` é a família do usuário logado (via `perfis`).
- **Função `salvar_despesa(payload jsonb)`**, executada numa única transação:
  - faz *upsert* da despesa pelo UUID, sendo idempotente;
  - na edição, confere o `atualizado_em` (bloqueio otimista);
  - substitui as parcelas e os rateios;
  - **valida:**
    - a soma das parcelas é igual ao valor da despesa;
    - a soma dos rateios é igual ao valor da despesa;
    - a soma dos rateios de cada parcela é igual ao valor da parcela;
    - a conta pertence à forma de pagamento escolhida (e é obrigatória se a forma exigir);
    - a forma e a conta estão ativas;
  - devolve um erro com mensagem clara em português.
- **Views:**
  - `v_meus_gastos`: parcelas × rateios de responsáveis `familia`;
  - `v_faturas`: por cartão e `mes_fatura`, com o total cheio e a soma por responsável;
  - `v_a_receber`: rateios de terceiros com `recebido_em` nulo.

---

## 10. Estrutura sugerida do projeto
```
supabase/migrations/0001_schema.sql
supabase/migrations/0002_rls.sql
supabase/migrations/0003_salvar_despesa.sql
supabase/migrations/0004_views.sql
supabase/seed.sql                  -- família, vínculo de usuários, grupos iniciais
src/lib/supabase.ts
src/lib/dinheiro.ts                -- centavos <-> BRL
src/lib/parcelas.ts (+ .test.ts)   -- divisão, fatura, vencimento, margem de fechamento
src/lib/rateio.ts   (+ .test.ts)   -- divisão por valor/% e por parcela
src/lib/localdb.ts                 -- Dexie: cache + fila
src/lib/sync.ts                    -- envio da fila, status, erros
src/components/PrimeiraParcela.tsx
src/components/DividirDespesa.tsx
src/pages/{Login,Lancar,Despesas,Pendencias,AReceber,Contas,Grupos,Responsaveis}.tsx
vite.config.ts                     -- PWA (manifest, ícones, service worker)
```

---

## 11. Ordem de implementação
1. Devcontainer com Node e projeto Vite/React/TS/Tailwind/PWA.
2. `dinheiro.ts`, `parcelas.ts` e `rateio.ts` **com testes** (o núcleo do app).
3. Migrations e seed do Supabase. O dono cria o projeto no supabase.com e informa `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` no `.env`.
4. Login e cadastros (Contas, Grupos/Subgrupos, Responsáveis).
5. Lançamento (1ª parcela com alerta e "Dividir"), fila offline e sincronização, mais a tela de Pendências.
6. Listagem (Meus gastos / Competência / Desembolso por fatura), edição e tela "A receber".
7. Deploy (Vercel) e instalação nos celulares.

---

## 12. Critérios de aceite

### Testes automáticos (Vitest)
- [ ] 100,00 em 3x = 33,34 + 33,33 + 33,33.
- [ ] Cartão com fechamento no dia 5 e vencimento no dia 12: uma compra no dia 4 cai na fatura do mês corrente; uma compra no dia 5 e uma no dia 6 caem na do mês seguinte.
- [ ] Cartão com fechamento no dia 28 e vencimento no dia 5: o vencimento cai no mês seguinte ao fechamento.
- [ ] Vencimento no dia 31 em fevereiro cai no último dia do mês; a virada de ano está correta.
- [ ] Margem 3, fechamento no dia 5: os dias 2 a 8 estão na margem, e os dias 1 e 9 não. A margem também funciona com fechamento no dia 1 e no dia 30 (virada de mês).
- [ ] Uma `primeira_fatura` escolhida manualmente desloca todas as parcelas.
- [ ] Rateio de 300,00 em 3x com 100,00 do terceiro, e de 100,00 em 3x com 50%: as somas por parcela e por responsável batem exatamente.

### Testes manuais
- [ ] Um lançamento online grava a despesa, as parcelas e os rateios no Supabase.
- [ ] **Offline** (DevTools → Offline): lançar 2 gastos, ver o contador, voltar a ficar online e conferir o envio sem duplicatas.
- [ ] **Erro:** desativar uma conta no Supabase e enviar um gasto offline com ela. Ele aparece em Pendências com a mensagem; corrigir e reenviar.
- [ ] **Conflito:** editar a mesma despesa em duas abas; a segunda edição é recusada com aviso.
- [ ] **Perto do fechamento:** a compra perto do fechamento aparece destacada e o Salvar fica bloqueado até confirmar. Ao escolher a outra fatura, as parcelas se deslocam e `fatura_alterada_manual` fica true.
- [ ] **Divisão:** 300,00 no Master com 100,00 para João.
  - "Meus gastos" = 200,00;
  - a fatura do Master = 300,00, com o detalhe de João;
  - "A receber" mostra João com 100,00; ao marcar como recebido, o saldo zera.
- [ ] O PWA instala no Android e no iPhone e abre no navegador do Windows com os mesmos dados.

---

## 13. Fora do escopo do MVP (próximas fases)
- **Relatórios completos no Windows:**
  - gráficos por grupo, mês, cartão e responsável;
  - projeção das faturas futuras;
  - exportação para Excel (SheetJS) e PDF.
- **Fatura com fechamento real por mês:** registrar o fechamento real de cada mês para ajustar automaticamente o cálculo do mês seguinte.
- **Outros recursos:** estornos, antecipação de parcelas e juros de parcelamento.
- **Receitas e orçamento:** cadastro de receitas e orçamento por grupo.
- Ajuste de vencimento para dia útil (fins de semana e feriados).
- Edição e exclusão offline.
- Notificações (ex.: vencimento de fatura).
- App nativo nas lojas via Capacitor.

## 14. Pontos a confirmar com o dono
- Compra feita **no próprio dia do fechamento**: o padrão adotado é a fatura seguinte.
- **Margem de alerta** padrão de 3 dias.
- Lista inicial de grupos e subgrupos (§3.4).

---

## 15. Histórico de versões

- **1.0 / MVP:** lançamento com fila offline, parcelas e faturas, divisão com terceiros, listagem, edição e cadastros.
- **1.1:** formas de pagamento viram cadastro, com as contas como cadastro filho (migration 0005). Siglas em formas, contas e grupos (0008).
- **1.2:** nomes únicos e subgrupo "Outros" obrigatório (0009); divisão por grupo/subgrupo com percentual e descrição por parte; excluir na listagem; filtros por loja e por descrição; busca no histórico (0010); ",00" automático nos valores; botão Sair no cabeçalho.
