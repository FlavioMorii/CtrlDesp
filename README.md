# ControleDespesas

PWA para lançar despesas no celular, controlar parcelas e faturas de cartão e separar a parte de terceiros.
A especificação completa está em [docs/ESPECIFICACAO.md](docs/ESPECIFICACAO.md).

**Stack:** Vite + React 18 + TypeScript + Tailwind + `vite-plugin-pwa` · Supabase (Postgres, Auth, RLS) · TanStack Query · Dexie (fila offline) · Vitest.

## Comandos

```bash
npm install
npm test            # testes (dinheiro, parcelas/faturas, rateio, despesa e tipos)
npm run test:watch  # mesmos testes, reexecutados a cada alteração
npm run typecheck   # checagem de tipos TypeScript, sem gerar arquivos
npm run dev         # http://localhost:5173 (também exposto na rede local)
npm run build       # typecheck + gera dist/ com service worker
npm run preview     # serve o dist/ gerado, para testar a versão de produção
npm run icons       # gera os ícones PNG em public/ (requer python3)
```

**Ambiente:** Node 22 (o `.devcontainer/devcontainer.json` já instala essa versão pela feature `ghcr.io/devcontainers/features/node`).

**Telas:** Login · Despesas (lista e edição) · Lançar · Pendências · A receber · Cadastros, com Formas de pagamento e contas, Grupos e Responsáveis.
As rotas estão em `src/App.tsx`.

## Configurar o Supabase (uma vez)

1. Crie um projeto em <https://supabase.com>.
2. No **SQL Editor**, rode, em ordem, os arquivos de `supabase/migrations/`:
   `0001_schema.sql`, `0002_rls.sql`, `0003_salvar_despesa.sql`, `0004_views.sql`, `0005_formas_pagamento.sql`, `0006_excluir_cadastros.sql`, `0007_versao_banco.sql`, `0008_siglas.sql`, `0009_nomes_unicos_outros.sql`, `0010_busca_historico.sql`, `0011_cartoes_titular.sql`, `0012_recebimento_parcial.sql`, `0013_mensagens.sql`, `0014_mensagens_editar.sql`, `0015_recorrentes.sql`, `0016_eventos.sql`, `0017_conferencias_saldo.sql`, `0018_lancamentos_pendentes.sql`, `0019_compra_com_vale.sql`, `0020_conferencia_vinculos.sql` e `0021_conferencia_ignorados.sql` e `0022_recebimentos_e_log_conferencia.sql` e `0023_planos_recebimento.sql`.
   Se faltar alguma, o app mostra no topo um aviso vermelho dizendo qual arquivo rodar.
   (Com a Supabase CLI: `supabase link` e depois `supabase db push`.)
3. Em **Authentication → Users → Add user**, crie os 2 ou 3 usuários (e-mail e senha, com "Auto Confirm User").
4. Edite `supabase/seed.sql` (nome da família e a lista `[e-mail, nome]`) e rode-o no SQL Editor.
   O seed cria a família, os grupos/subgrupos iniciais, as formas de pagamento iniciais, a conta "Carteira" (em Dinheiro) e um responsável "família" para cada usuário,
   que vira o responsável padrão dele. Ele pode ser executado de novo para vincular usuários novos.
5. Copie `.env.example` para `.env` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
   (Project Settings → API).
6. No app, em **Cadastros → Formas de pagamento e contas**, cadastre os cartões dentro de "Crédito" (dias de fechamento
   e vencimento) e as contas bancárias dentro de Pix, Débito, Boleto etc. Em **Responsáveis**, cadastre os terceiros (ex.: "João").

## Código no GitHub

O projeto já é um repositório git local. Para ter backup e poder publicar na Vercel:

1. Crie um repositório **privado** vazio no GitHub (sem README).
2. No terminal do projeto:
   ```bash
   git remote add origin https://github.com/SEU-USUARIO/despesas-familia.git
   git push -u origin main
   ```
O `.env` (com as chaves do Supabase) não vai para o repositório.

## Deploy (Vercel)

1. Importe o repositório na Vercel (framework: Vite; build `npm run build`; saída `dist`).
2. Configure as variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. O `vercel.json` já redireciona as rotas para `index.html`. (Na Netlify, `public/_redirects` faz o mesmo.)

**Instalação:** Android (Chrome) → menu → "Instalar app". iPhone (Safari) → Compartilhar → "Adicionar à Tela de Início".
Windows → abrir no navegador (Edge/Chrome também permitem instalar).

> O PWA precisa de HTTPS. Para testar no celular pela rede local, use o endereço publicado na Vercel,
> ou um túnel HTTPS; em `http://IP:5173` o service worker não é registrado.

## Organização

| Caminho | Conteúdo |
|---|---|
| `src/pages/` | uma tela por arquivo (Login, Lançar, Despesas, EditarDespesa, Pendencias, AReceber, Cadastros, FormasPagamento, Grupos, Responsaveis) |
| `src/components/` | componentes compartilhados: `Layout`, `DespesaForm`, `DividirDespesa`, `CampoNomeSigla`, `PrimeiraParcela`, `ExcluirCadastro`, `AtualizacaoApp` (aviso de nova versão) |
| `src/lib/dinheiro.ts` | centavos ↔ texto em R$ |
| `src/lib/parcelas.ts` | divisão em parcelas, cálculo da fatura (função `calcularFatura`), vencimento, margem de fechamento |
| `src/lib/rateio.ts` | divisão por valor/% e distribuição exata por parcela |
| `src/lib/despesa.ts` | modelo do formulário e montagem do payload enviado ao banco |
| `src/lib/tipos.ts` | tipos do domínio (forma de pagamento, conta, responsável, grupo) e ordenação das formas |
| `src/lib/localdb.ts` | Dexie: cache dos cadastros e fila de lançamentos |
| `src/lib/armazenamento.ts` | pede ao navegador que não apague os dados locais (IndexedDB) |
| `src/lib/prefs.ts` | preferências por aparelho (última forma e última conta usadas) |
| `src/lib/sync.ts` | envio da fila, status `pendente`/`erro`, contadores |
| `src/lib/online.ts` | hook `useOnline`, usado para bloquear ações que exigem conexão |
| `src/lib/consultas.ts` | consultas de listagem, edição e "a receber" |
| `src/lib/cadastros.ts` | baixa os cadastros do Supabase para o cache local e expõe os hooks de leitura |
| `src/lib/auth.tsx` | sessão e login com Supabase Auth |
| `src/lib/estadoSessao.ts` | hook parecido com `useState`, mas guardado em `sessionStorage`: a tela mantém o estado ao voltar |
| `src/lib/supabase.ts` | cliente Supabase, configurado pelas variáveis `VITE_*` |
| `src/lib/versaoBanco.ts` | confere se o banco tem todas as migrations que o app espera |
| `src/lib/uuid.ts` | geração de UUIDs no aparelho (para a fila offline) |
| `supabase/migrations/` | tabelas, RLS, `salvar_despesa`/`excluir_despesa`, views `v_meus_gastos`, `v_faturas`, `v_a_receber`; a `0005` transforma as formas de pagamento em cadastro, com as contas como filhas; a `0008` adiciona siglas |
| `supabase/seed.sql` | família, usuários e cadastros iniciais (editar antes de rodar) |
| `docs/ESPECIFICACAO.md` | especificação funcional e decisões de arquitetura |
| `scripts/gerar_icones.py` | gera os ícones do PWA sem dependências externas |
| `vite.config.ts` | configuração do Vite, do PWA (manifest e service worker) e do Vitest |

### Regras importantes

- **Toda migration nova** deve terminar recriando `versao_banco()` com o seu número e atualizar
  `VERSAO_BANCO_ESPERADA` em `src/lib/versaoBanco.ts` (e o mapa de arquivos ali). Assim o app avisa quando o banco está atrasado.
- **Atualizações do app** não recarregam a página sozinhas: aparece "Nova versão disponível — Atualizar".

- **Nomes únicos** nos cadastros (grupo na família; subgrupo no grupo; forma na família; conta na forma; responsável na família), sem diferenciar maiúsculas nem espaços nas pontas. Cada grupo tem sempre um subgrupo **Outros**, criado automaticamente, que não pode ser renomeado, desativado nem excluído; nas listas ele fica por último.
- **Cartões adicionais** apontam para um cartão titular da mesma forma. O adicional copia fechamento, vencimento e alerta do titular (o banco mantém isso sincronizado), e a fatura é vista por cartão ou por titular + adicionais.
- **Mensagens a lançar** (tela Mensagens, rota `/mensagens`): a leitura é local, por expressões regulares; o texto fica guardado na tabela `mensagens`, visível para toda a família. O cartão é reconhecido pelos 4 últimos dígitos (campo no cadastro do cartão).
- **Despesas recorrentes** (tela Cadastros › Despesas recorrentes): o cadastro guarda o modelo do lançamento. Cada mês não confirmado é calculado a partir dele, sem gravar nada; ao confirmar (ou pular), o mês fica registrado em `recorrentes_meses`. Alterações no cadastro valem para os meses ainda não confirmados.
- **Eventos** (Cadastros › Eventos): cada lançamento pode ter um evento, como uma viagem. Grupos marcados como "não é gasto" (ex.: recarga de tag) continuam na fatura, mas ficam fora dos totais de gastos e dos gráficos.
- **Conferência de saldo** (Cadastros › Conferência de saldo): compara o saldo do extrato (ex.: tag) com o saldo esperado (anterior − consumo lançado). Recarga de tag é lançada no cartão, num grupo que não é gasto, com a **conta/tag que recebeu** (`despesas.conta_destino_id`, migration 0030); essas recargas somam ao saldo esperado. A diferença mostra o que entrou sem lançamento (saiu mais, pedágio sem lançar, ou entrou mais, recarga sem conta de destino).
- **Conferência de fatura** (Cadastros › Conferência de fatura): lê o CSV do cartão exportado pelo banco (Windows-1252, separador `;`) e compara cada lançamento com as parcelas do app, pelo final do cartão, valor e parcela. Mostra o que está no extrato e não foi lançado, e o que foi lançado e não está no extrato. Os vínculos feitos à mão (linha do extrato ↔ parcela do app) são salvos em `conferencias_vinculos` e valem nas próximas conferências, inclusive com exportações de outro período. A linha do extrato é identificada por final, data, descrição, valor e parcela; a parcela do app, por despesa e número. Ao confirmar um vínculo com valor diferente, a parcela do app pode ser ajustada para o valor do extrato: a diferença sai da última parcela (o total da compra não muda). Se a parcela ajustada for a última, o total da compra muda pela diferença.
- **Compra com vale/cashback:** em Lançar, o link "Parte paga com vale/cashback" abre o valor pago com vale e a forma (à vista, sem conta, ex.: Vale-presente / cashback). O app grava duas despesas ligadas por `compra_id`: a parte do cartão (total menos o vale) e a parte do vale. A fatura leva só a parte do cartão; a listagem mostra as duas numa linha. Só na tela de novo lançamento; excluir apaga as duas partes.
- **Recebimentos de terceiros:** cada valor recebido fica registrado em `recebimentos` (data e descrição opcionais). A conferência de fatura guarda um log de cada processamento em `conferencias_arquivos` (Histórico de processamentos, no fim da tela).
- **Plano de pagamento de terceiro** (A receber › Acompanhamento): cronograma combinado (total, parcelas e 1º pagamento) que não altera o cartão. Os recebimentos registrados são aplicados às parcelas em ordem de data; cada parcela fica como paga, parcial, atrasada ou a vencer.
- **Pares desfeitos na conferência:** o pareamento automático (mesmo cartão, valor e parcela) pode errar quando há lançamentos de mesmo valor. Em "Conferidos", "não é este par: desfazer" grava a recusa em `conferencias_recusas`: o par não casa de novo, e a linha e a parcela voltam para as listas de sem par, para vincular a correta. "Pares desfeitos" permite remover a recusa.
- **Ajuste do mês em recorrentes:** o valor de um mês pode ser ajustado (ex.: a conta de energia chegou) sem confirmar o mês. Fica em `recorrentes_ajustes` e vale para o total previsto; ao confirmar, o ajuste some.
- **Plano de pagamento por compra (A receber):** o plano fica ligado à compra (`planos_recebimento.compra_id`). As parcelas dessa compra saem da lista e são substituídas pelas parcelas mensais do plano. Só entram no plano os pagamentos que a pessoa marca ao criar (`criar_plano_compra` desfaz as baixas deles) e os que ela aplica ao plano em "Recebeu?" (`recebimentos.plano_id`); esses não dão baixa nas parcelas. Os planos antigos, por terceiro, continuam como antes.
- **Editar lançamento com vale ou divisão:** em Editar, "Parte paga com vale/cashback" e "Dividir por grupo/subgrupo" aparecem quando a despesa pode ser refeita. Não aparecem se ela tem recebimentos de terceiros, plano de pagamento, já é parte de uma compra dividida ou está vinculada à conferência de fatura. Nesse último caso, o botão "Desfazer vínculo" libera a edição. A 1ª parte continua sendo a própria despesa; as demais são novas.
- **Arquivo da conferência no banco:** o CSV escolhido em Conferência de fatura fica em `conferencias_csv` (vale o mais recente). Assim, o mesmo arquivo aparece em qualquer aparelho e para qualquer pessoa da família.
- **Lançamentos pendentes:** compras sem todos os dados (ex.: grupo ainda não definido) são guardadas em `lancamentos_pendentes`, fora de totais e faturas, até serem completadas. Aparecem no topo da listagem de Despesas.
- Valores sempre em **centavos inteiros**. A sobra da divisão vai para a 1ª parcela.
- A regra de fechamento/vencimento fica só em `src/lib/parcelas.ts` (`calcularFatura` / `datasDaFatura`).
- Todo lançamento novo vai **primeiro para a fila local** (UUID gerado no aparelho) e depois é enviado.
  `salvar_despesa` é idempotente: reenviar o mesmo UUID não duplica.
- Edição e exclusão só funcionam online e usam bloqueio otimista (`atualizado_em`).
- Ao editar uma despesa, as marcações de "recebido" são mantidas quando o número da parcela e o responsável continuam os mesmos.
