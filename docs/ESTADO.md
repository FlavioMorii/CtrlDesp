# Estado do projeto ControleDespesas

Documento para retomar o trabalho sem depender da memória de uma conversa. Atualize-o a cada entrega.

**Última atualização:** 2026-12-04. **Último commit no `main`:** `67a6511` ("Conferência: desfazer par automático").

## Migrations no Supabase

Todas as migrations de `supabase/migrations/` (0001 a 0026) foram rodadas no banco de produção. O app espera a versão 26 (`VERSAO_BANCO_ESPERADA` em `src/lib/versaoBanco.ts`). Se o banco estiver atrasado, o app mostra um aviso vermelho com o arquivo que falta.

| Migration | Conteúdo |
|---|---|
| 0018 | lançamentos pendentes |
| 0019 | compra paga com vale/cashback (`compra_id`) |
| 0020 | vínculos manuais na conferência de fatura |
| 0021 | linhas ignoradas na conferência |
| 0022 | recebimentos com data e descrição; log das conferências |
| 0023 | plano de pagamento de terceiros |
| 0024 | finais extras por cartão, vínculos múltiplos, de-para de lojas, baixas de recebimentos |
| 0025 | situação das parcelas de cartão na última conferência |
| 0026 | recusas de pares automáticos da conferência |

## Funcionalidades em produção

- **Lançar:** pendentes; "Parte paga com vale/cashback" (a outra parte da compra vai para outra forma, e segue a divisão do cartão); "Criar lançamento" a partir de uma linha da conferência, com a 1ª fatura preenchida pelo extrato.
- **Despesas:** listagem com filtros; exportação CSV da lista filtrada; recorrentes do mês ordenadas pela data prevista; selo "conferida" nas compras de cartão.
- **Conferência de fatura (CSV do banco):**
  - compara por final do cartão, valor e número da parcela; o mês de comparação é o do vencimento do arquivo;
  - pares automáticos podem ser desfeitos ("não é este par");
  - vínculos manuais salvos (inclusive com diferença de valor, que pode ajustar a parcela do app);
  - linhas ignoradas salvas;
  - log dos processamentos; alterar lançamento e voltar para a conferência.
- **A receber:** recebimentos com data e descrição, com histórico; plano de pagamento do terceiro, com cronograma e situação de cada parcela; agrupamento por mês ou por cartão (titular e adicionais); cartão no nome da parcela (visão por mês); blocos recolhíveis (começam fechados).
- **Recorrentes:** ordenação por dia ou nome; rolagem ao editar.
- **Ícone do app:** `public/pwa-512x512.png` é a casa com moedas. Se a imagem antiga (cédula) aparecer ao instalar, é cache do navegador ou do app já instalado; desinstale e instale de novo.

## Não testado no navegador

As telas abaixo passaram só pelo typecheck, pelos testes de unidade e, quando havia SQL, por um banco de teste (PGlite). **Teste no navegador antes de usar com dados reais:**

- conferência de fatura (vínculos, desfazer par, ajuste de parcela, log);
- A receber (plano de terceiro, agrupamento, recolher blocos);
- Lançar com "Parte paga com vale/cashback" e com "Criar lançamento" vindo da conferência.

## Decisões em vigor (podem ser revistas)

- Pareamento automático da conferência exige o mesmo número e total de parcela. Mesmo valor com parcela diferente vira sugestão, não par.
- Parcelas de uma compra paga com vale: a parte do vale segue a mesma divisão (proporcional) da parte do cartão.
- Fatura comparada pelo mês do vencimento do arquivo, não pelo título ("Fechada - Novembro" que vence em dezembro vira dezembro).
- Valores em centavos inteiros; sobra de divisão vai para a 1ª parcela.
- A Vercel publica a partir do branch `main` no GitHub (sem acesso direto daqui).

## Como trabalhar

- Commit e push só quando o usuário pedir. Não fazer merge automático.
- Antes de editar, conferir `git status` e `git log`: o repositório pode ter mudado fora da conversa.
- Verificações: `npx tsc -b --noEmit` (tipos), `npx vitest run` (testes; 180 na última rodada), `npm run build` (pode passar de 120 s; rodar em background).
- Rodar o app local: `npx vite --host 0.0.0.0 --port 5173 --strictPort`. Após editar, reinicie o servidor (o watcher do WSL serve código antigo às vezes).

## Pendências

- Testar as telas listadas acima no navegador, com dados reais.
- Nenhuma pendência de banco: 0018 a 0026 estão rodadas.
