# Despesas da Família

PWA para lançar despesas no celular, controlar parcelas e faturas de cartão e separar a parte de terceiros.
A especificação completa está em [docs/ESPECIFICACAO.md](docs/ESPECIFICACAO.md).

**Stack:** Vite + React 18 + TypeScript + Tailwind + `vite-plugin-pwa` · Supabase (Postgres, Auth, RLS) · TanStack Query · Dexie (fila offline) · Vitest.

## Comandos

```bash
npm install
npm test          # testes de parcelas, faturas, rateio e montagem do payload
npm run dev       # http://localhost:5173 (também exposto na rede local)
npm run build     # gera dist/ com service worker
npm run icons     # regera os ícones PNG em public/
```

## Configurar o Supabase (uma vez)

1. Crie um projeto em <https://supabase.com>.
2. No **SQL Editor**, rode, em ordem, os arquivos de `supabase/migrations/`:
   `0001_schema.sql`, `0002_rls.sql`, `0003_salvar_despesa.sql`, `0004_views.sql`, `0005_formas_pagamento.sql`, `0006_excluir_cadastros.sql`, `0007_versao_banco.sql` e `0008_siglas.sql`.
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
| `src/lib/dinheiro.ts` | centavos ↔ texto em R$ |
| `src/lib/parcelas.ts` | divisão em parcelas, cálculo da fatura (função `calcularFatura`), vencimento, margem de fechamento |
| `src/lib/rateio.ts` | divisão por valor/% e distribuição exata por parcela |
| `src/lib/despesa.ts` | modelo do formulário e montagem do payload enviado ao banco |
| `src/lib/localdb.ts` | Dexie: cache dos cadastros e fila de lançamentos |
| `src/lib/sync.ts` | envio da fila, status `pendente`/`erro`, contadores |
| `src/lib/consultas.ts` | consultas de listagem, edição e "a receber" |
| `supabase/migrations/` | tabelas, RLS, `salvar_despesa`/`excluir_despesa`, views `v_meus_gastos`, `v_faturas`, `v_a_receber`; a `0005` transforma as formas de pagamento em cadastro, com as contas como filhas |

### Regras importantes

- **Toda migration nova** deve terminar recriando `versao_banco()` com o seu número e atualizar
  `VERSAO_BANCO_ESPERADA` em `src/lib/versaoBanco.ts` (e o mapa de arquivos ali). Assim o app avisa quando o banco está atrasado.
- **Atualizações do app** não recarregam a página sozinhas: aparece "Nova versão disponível — Atualizar".

- Valores sempre em **centavos inteiros**. A sobra da divisão vai para a 1ª parcela.
- A regra de fechamento/vencimento fica só em `src/lib/parcelas.ts` (`calcularFatura` / `datasDaFatura`).
- Todo lançamento novo vai **primeiro para a fila local** (UUID gerado no aparelho) e depois é enviado.
  `salvar_despesa` é idempotente: reenviar o mesmo UUID não duplica.
- Edição e exclusão só funcionam online e usam bloqueio otimista (`atualizado_em`).
- Ao editar uma despesa, as marcações de "recebido" são mantidas quando o número da parcela e o responsável continuam os mesmos.
