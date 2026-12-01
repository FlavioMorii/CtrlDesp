// Confere a fatura do CSV com os lançamentos (parcelas com mes_fatura) do app, cartão a cartão, pelo final do cartão.
import { supabase } from './supabase'
import type { FaturaCsv, LancamentoFatura } from './faturaCsv'
import type { DataISO } from './parcelas'

/** Uma parcela lançada no app que cai na fatura. */
export interface LancamentoApp {
  id: string
  final: string
  valorCentavos: number
  numero: number
  total: number
  data: DataISO
  loja: string | null
}

export interface ResultadoFatura {
  conferidos: number
  /** Está no extrato do banco e não foi lançado (ou está com outro valor) no app. */
  naoLancados: LancamentoFatura[]
  /** Está lançado no app na fatura e não aparece no extrato. */
  naoNoExtrato: LancamentoApp[]
  /** Finais que aparecem no CSV e não estão cadastrados como cartão (campo "Final" da conta). */
  finaisSemCadastro: string[]
  somaExtratoCentavos: number
  somaAppCentavos: number
}

/** Pareia por cartão (final) e valor. Primeiro tenta o mesmo número de parcela; depois só o valor. */
export function compararFatura(fatura: FaturaCsv, lancApp: LancamentoApp[], finaisCadastrados: Set<string>): ResultadoFatura {
  const restantes = [...lancApp]
  const naoLancados: LancamentoFatura[] = []
  const pendentes: LancamentoFatura[] = []
  let conferidos = 0

  const numeroDo = (l: LancamentoFatura) => ({ numero: l.parcela?.numero ?? 1, total: l.parcela?.total ?? 1 })

  // Passo 1: mesmo cartão, mesmo valor e mesma parcela.
  for (const l of fatura.lancamentos) {
    const { numero, total } = numeroDo(l)
    const i = restantes.findIndex((a) => a.final === l.final && a.valorCentavos === l.valorCentavos && a.numero === numero && a.total === total)
    if (i >= 0) {
      restantes.splice(i, 1)
      conferidos++
    } else pendentes.push(l)
  }
  // Passo 2: mesmo cartão e mesmo valor, qualquer parcela (ex.: data de cobrança diferente da parcela esperada).
  for (const l of pendentes) {
    const i = restantes.findIndex((a) => a.final === l.final && a.valorCentavos === l.valorCentavos)
    if (i >= 0) {
      restantes.splice(i, 1)
      conferidos++
    } else naoLancados.push(l)
  }

  const finaisCsv = new Set([...fatura.cartoes.map((c) => c.final), ...fatura.lancamentos.map((l) => l.final)])
  const finaisSemCadastro = [...finaisCsv].filter((f) => f && !finaisCadastrados.has(f)).sort()

  return {
    conferidos,
    naoLancados,
    naoNoExtrato: restantes.sort((a, b) => a.data.localeCompare(b.data)),
    finaisSemCadastro,
    somaExtratoCentavos: fatura.lancamentos.reduce((s, l) => s + l.valorCentavos, 0),
    somaAppCentavos: lancApp.reduce((s, a) => s + a.valorCentavos, 0),
  }
}

/** Parcelas do mês de fatura nas contas (cartões) informadas. */
export async function buscarLancamentosApp(mesFatura: DataISO, contas: { id: string; final: string }[]): Promise<LancamentoApp[]> {
  if (contas.length === 0) return []
  const finalDaConta = new Map(contas.map((c) => [c.id, c.final]))
  const { data, error } = await supabase
    .from('parcelas')
    .select('id, numero, valor_centavos, despesas!inner(data, loja, qtd_parcelas, conta_id)')
    .eq('mes_fatura', mesFatura)
    .in('despesas.conta_id', [...finalDaConta.keys()])
    .limit(5000)
  if (error) throw error
  type Linha = { id: string; numero: number; valor_centavos: number; despesas: { data: DataISO; loja: string | null; qtd_parcelas: number; conta_id: string } }
  return ((data ?? []) as unknown as Linha[]).map((r) => ({
    id: r.id,
    final: finalDaConta.get(r.despesas.conta_id) ?? '',
    valorCentavos: Number(r.valor_centavos),
    numero: r.numero,
    total: r.despesas.qtd_parcelas,
    data: r.despesas.data,
    loja: r.despesas.loja,
  }))
}
