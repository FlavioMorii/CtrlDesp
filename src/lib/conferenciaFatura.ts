// Confere o CSV do cartão com os lançamentos (parcelas) do app, pelo final do cartão, pelo valor e pela parcela.
// Vínculos feitos à mão ficam salvos (tabela conferencias_vinculos) e valem nas próximas conferências.
import { supabase } from './supabase'
import type { CartaoFatura, FaturaCsv, LancamentoFatura } from './faturaCsv'
import { formatarDiaMes, somarMesesFatura, type DataISO } from './parcelas'
import { mesVizinho } from './consultas'
import { centavosParaInput, formatarBRL } from './dinheiro'
import { normalizarTexto } from './busca'
import type { SugestaoLancamento } from './mensagem'

/** Uma parcela lançada no app que cai na fatura. */
export interface LancamentoApp {
  /** Id da parcela (só para exibir e para as listas da tela). */
  id: string
  despesaId: string
  final: string
  valorCentavos: number
  numero: number
  total: number
  data: DataISO
  loja: string | null
  /** Valor total da compra (despesa), para mostrar junto da parcela. */
  valorCompraCentavos: number
  /** Fatura em que o app colocou a parcela (pelo fechamento e vencimento cadastrados no cartão). */
  mesFatura: DataISO
}

/** Vínculo salvo entre uma linha do extrato (pela chave) e uma parcela do app (despesa + número). */
export interface VinculoSalvo {
  id: string
  chave_extrato: string
  despesa_id: string
  numero: number
  divergente: boolean
  resumo: string
}

export interface ResultadoFatura {
  conferidos: number
  /** Quantos dos conferidos vieram de vínculos salvos (feitos à mão em conferências anteriores ou nesta). */
  vinculadosSalvos: number
  /** Está no extrato do banco e não foi lançado (ou está com outro valor) no app. */
  naoLancados: LancamentoFatura[]
  /** Está lançado no app na fatura e não aparece no extrato. */
  naoNoExtrato: LancamentoApp[]
  /** Linhas do extrato ignoradas (pagamentos, estornos, testes), que não entram na conferência. */
  ignorados: number
  /** Linhas do extrato sem par exato, mas com uma parcela do app de mesmo número e total e valor diferente. */
  sugestoes: { linha: LancamentoFatura; app: LancamentoApp }[]
  /** Conferidos automaticamente, mas o app lança a parcela em outra fatura (provável cadastro de fechamento/vencimento diferente). */
  emOutraFatura: { linha: LancamentoFatura; app: LancamentoApp }[]
  /** Finais que aparecem no CSV e não estão cadastrados como cartão (campo "Final" da conta). */
  finaisSemCadastro: string[]
  somaExtratoCentavos: number
  somaAppCentavos: number
}

/** Identifica a linha do extrato de forma estável entre exportações. */
export function chaveDoExtrato(l: LancamentoFatura): string {
  const parcela = l.parcela ? `${l.parcela.numero}/${l.parcela.total}` : '-'
  return [l.final, l.data, normalizarTexto(l.descricao), l.valorCentavos, parcela].join('|')
}

/** Diferenças entre uma linha do extrato e um lançamento do app. Vazio = batem. */
export function divergencias(l: LancamentoFatura, a: LancamentoApp): string[] {
  const motivos: string[] = []
  if (l.valorCentavos !== a.valorCentavos) {
    motivos.push(`valor: extrato ${formatarBRL(l.valorCentavos)}, app ${formatarBRL(a.valorCentavos)}`)
  }
  if (l.final !== a.final) motivos.push(`cartão: extrato final ${l.final}, app final ${a.final}`)
  const numeroExtrato = l.parcela?.numero ?? 1
  const totalExtrato = l.parcela?.total ?? 1
  if (numeroExtrato !== a.numero || totalExtrato !== a.total) {
    motivos.push(`parcela: extrato ${numeroExtrato}/${totalExtrato}, app ${a.numero}/${a.total}`)
  }
  return motivos
}

/**
 * Compara a fatura com os lançamentos do app. Primeiro aplica os vínculos salvos (quando a linha e a parcela
 * ainda existem); depois pareia o restante por cartão e valor (mesma parcela primeiro, depois só o valor).
 */
export function compararFatura(
  fatura: FaturaCsv,
  lancApp: LancamentoApp[],
  finaisCadastrados: Set<string>,
  vinculos: VinculoSalvo[] = [],
  ignoradas: Set<string> = new Set(),
): ResultadoFatura {
  // O app lança a parcela no mês do vencimento da fatura.
  const mes = fatura.mesVencimento ?? fatura.mesFatura
  // Linhas ignoradas (pagamentos, estornos, testes) não entram na conferência.
  const todas = fatura.lancamentos
  const linhas = todas.filter((l) => !ignoradas.has(chaveDoExtrato(l)))
  const ignorados = todas.length - linhas.length
  // Parcelas da fatura primeiro: as de outro mês só casam se não houver uma da fatura.
  const restantes = [...lancApp].sort((a, b) => (a.mesFatura === mes ? 0 : 1) - (b.mesFatura === mes ? 0 : 1))
  const emOutraFatura: { linha: LancamentoFatura; app: LancamentoApp }[] = []
  let conferidos = 0
  let vinculadosSalvos = 0

  // Passo 0: vínculos salvos.
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]
    const v = vinculos.find((x) => x.chave_extrato === chaveDoExtrato(l))
    if (!v) continue
    const iApp = restantes.findIndex((a) => a.despesaId === v.despesa_id && a.numero === v.numero)
    if (iApp >= 0) {
      linhas.splice(i, 1)
      restantes.splice(iApp, 1)
      conferidos++
      vinculadosSalvos++
    }
  }

  const numeroDo = (l: LancamentoFatura) => ({ numero: l.parcela?.numero ?? 1, total: l.parcela?.total ?? 1 })
  const naoLancados: LancamentoFatura[] = []

  // Passo 1: mesmo cartão, mesma parcela (número e total) e mesmo valor.
  // Só a parcela de mesmo número casa: parcelas de uma compra têm o mesmo valor, então casar só pelo valor
  // pode pôr a 7/10 no lugar da 8/10.
  const pendentes: LancamentoFatura[] = []
  for (const l of linhas) {
    const { numero, total } = numeroDo(l)
    const i = restantes.findIndex((a) => a.final === l.final && a.valorCentavos === l.valorCentavos && a.numero === numero && a.total === total)
    if (i >= 0) {
      const [a] = restantes.splice(i, 1)
      conferidos++
      if (a.mesFatura !== mes) emOutraFatura.push({ linha: l, app: a })
    } else pendentes.push(l)
  }

  // Sem par exato: se houver uma única parcela de mesmo número e total com outro valor, é sugerida (a pessoa confirma).
  const sugestoes: { linha: LancamentoFatura; app: LancamentoApp }[] = []
  for (const l of pendentes) {
    naoLancados.push(l)
    const { numero, total } = numeroDo(l)
    const candidatas = restantes.filter((a) => a.final === l.final && a.numero === numero && a.total === total)
    if (candidatas.length === 1) sugestoes.push({ linha: l, app: candidatas[0] })
  }

  const finaisCsv = new Set([...fatura.cartoes.map((c) => c.final), ...todas.map((l) => l.final)])
  const finaisSemCadastro = [...finaisCsv].filter((f) => f && !finaisCadastrados.has(f)).sort()
  // Parcelas de outras faturas que sobraram não são divergência desta fatura.
  const daFatura = lancApp.filter((a) => a.mesFatura === mes)

  return {
    conferidos,
    vinculadosSalvos,
    ignorados,
    naoLancados,
    sugestoes,
    naoNoExtrato: restantes.filter((a) => a.mesFatura === mes).sort((a, b) => a.data.localeCompare(b.data)),
    emOutraFatura,
    finaisSemCadastro,
    somaExtratoCentavos: linhas.reduce((s, l) => s + l.valorCentavos, 0),
    somaAppCentavos: daFatura.reduce((s, a) => s + a.valorCentavos, 0),
  }
}

/**
 * Avisa quando o vencimento do arquivo não é o dia de vencimento cadastrado no cartão.
 * Como a fatura de cada parcela sai do cadastro, a divergência de dia costuma gerar parcelas no mês errado.
 */
export function alertasVencimento(
  cartoes: CartaoFatura[],
  contas: { nome: string; ultimos_digitos?: string | null; dia_vencimento: number | null }[],
): string[] {
  const avisos: string[] = []
  for (const c of cartoes) {
    if (!c.vencimento) continue
    const conta = contas.find((x) => x.ultimos_digitos === c.final)
    if (!conta) continue
    const dia = Number(c.vencimento.slice(8, 10))
    if (conta.dia_vencimento !== dia) {
      avisos.push(`Cartão ${conta.nome} (final ${c.final}): o arquivo indica vencimento dia ${dia}, o cadastro tem ${conta.dia_vencimento ?? 'nenhum'}. Ajuste o cadastro, senão as parcelas podem cair na fatura do mês errado.`)
    }
  }
  return avisos
}

/** Parcelas do mês de fatura nas contas (cartões) informadas. */
/** Parcelas dos cartões na fatura do mês e nos dois meses vizinhos (o app pode ter colocado a parcela numa fatura vizinha). */
export async function buscarLancamentosApp(mesFatura: DataISO, contas: { id: string; final: string }[]): Promise<LancamentoApp[]> {
  if (contas.length === 0) return []
  const finalDaConta = new Map(contas.map((c) => [c.id, c.final]))
  const { data, error } = await supabase
    .from('parcelas')
    .select('id, numero, valor_centavos, mes_fatura, despesas!inner(id, data, loja, qtd_parcelas, conta_id, valor_centavos)')
    .gte('mes_fatura', mesVizinho(mesFatura, -1))
    .lte('mes_fatura', mesVizinho(mesFatura, 1))
    .in('despesas.conta_id', [...finalDaConta.keys()])
    .limit(5000)
  if (error) throw error
  type Linha = { id: string; numero: number; valor_centavos: number; mes_fatura: DataISO; despesas: { id: string; data: DataISO; loja: string | null; qtd_parcelas: number; conta_id: string; valor_centavos: number } }
  return ((data ?? []) as unknown as Linha[]).map((r) => ({
    mesFatura: r.mes_fatura,
    valorCompraCentavos: Number(r.despesas.valor_centavos),
    id: r.id,
    despesaId: r.despesas.id,
    final: finalDaConta.get(r.despesas.conta_id) ?? '',
    valorCentavos: Number(r.valor_centavos),
    numero: r.numero,
    total: r.despesas.qtd_parcelas,
    data: r.despesas.data,
    loja: r.despesas.loja,
  }))
}

export async function buscarVinculos(): Promise<VinculoSalvo[]> {
  const { data, error } = await supabase
    .from('conferencias_vinculos')
    .select('id, chave_extrato, despesa_id, numero, divergente, resumo')
    .order('criado_em', { ascending: true })
  if (error) throw error
  return (data ?? []) as VinculoSalvo[]
}

/** Grava o vínculo. Uma linha do extrato e uma parcela só podem estar em um vínculo: o antigo é substituído. */
export async function salvarVinculo(v: { chave: string; a: LancamentoApp; divergente: boolean; resumo: string }): Promise<void> {
  const { error: e1 } = await supabase.from('conferencias_vinculos').delete().eq('chave_extrato', v.chave)
  if (e1) throw e1
  const { error: e2 } = await supabase.from('conferencias_vinculos').delete().eq('despesa_id', v.a.despesaId).eq('numero', v.a.numero)
  if (e2) throw e2
  const { error } = await supabase.from('conferencias_vinculos').insert({
    chave_extrato: v.chave,
    despesa_id: v.a.despesaId,
    numero: v.a.numero,
    divergente: v.divergente,
    resumo: v.resumo,
  })
  if (error) throw error
}

export async function desfazerVinculo(id: string): Promise<void> {
  const { error } = await supabase.from('conferencias_vinculos').delete().eq('id', id)
  if (error) throw error
}

/** Texto curto do vínculo, para a lista de vínculos salvos. */
export function resumoDoVinculo(l: LancamentoFatura, a: LancamentoApp): string {
  const parteExtrato = `${formatarDiaMes(l.data)} ${l.descricao}${l.parcela ? ` (${l.parcela.numero}/${l.parcela.total})` : ''} · final ${l.final} · ${formatarBRL(l.valorCentavos)}`
  const parteApp = `${a.loja ?? 'sem loja'}${a.total > 1 ? ` (${a.numero}/${a.total})` : ''} · ${formatarBRL(a.valorCentavos)}`
  return `${parteExtrato} ↔ ${parteApp}`
}

/**
 * Sugestão para lançar uma linha do extrato que não está no app.
 * Em compra parcelada, o valor total é estimado pela parcela (parcela × total) e a quantidade de parcelas é a do extrato.
 */
export function lancamentoParaSugestao(
  l: LancamentoFatura,
  contas: { id: string; ultimos_digitos?: string | null; forma_pagamento_id: string }[],
  mesFatura: DataISO,
): SugestaoLancamento {
  const avisos: string[] = []
  const conta = contas.find((c) => c.ultimos_digitos === l.final)
  if (!conta) avisos.push(`Cartão final ${l.final} não cadastrado: escolha a forma e a conta.`)
  const total = l.parcela?.total ?? 1
  // A parcela desta linha cai em mesFatura; a 1ª parcela, n−1 meses antes.
  const numero = l.parcela?.numero ?? 1
  const primeiraFatura = somarMesesFatura(mesFatura, -(numero - 1))
  if (l.parcela) avisos.push(`Parcela ${numero} de ${total}: total estimado pela parcela. 1ª fatura preenchida pelo extrato (${primeiraFatura.slice(0, 7)}).`)
  return {
    valorTexto: centavosParaInput(l.valorCentavos * total),
    data: l.data,
    loja: l.descricao,
    formaId: conta?.forma_pagamento_id ?? null,
    contaId: conta?.id ?? null,
    parcelas: total,
    primeiraFatura,
    avisos,
  }
}

/** Linha do extrato que a conferência desconsidera (ex.: pagamento não lançado no app, estorno de teste). */
export interface IgnoradoSalvo {
  id: string
  chave_extrato: string
  resumo: string
}

export async function buscarIgnorados(): Promise<IgnoradoSalvo[]> {
  const { data, error } = await supabase
    .from('conferencias_ignorados')
    .select('id, chave_extrato, resumo')
    .order('criado_em', { ascending: true })
  if (error) throw error
  return (data ?? []) as IgnoradoSalvo[]
}

export async function salvarIgnorado(l: LancamentoFatura): Promise<void> {
  const parcela = l.parcela ? ` (${l.parcela.numero}/${l.parcela.total})` : ''
  const resumo = `${formatarDiaMes(l.data)} ${l.descricao}${parcela} · final ${l.final} · ${formatarBRL(l.valorCentavos)}`
  const { error } = await supabase.from('conferencias_ignorados').insert({ chave_extrato: chaveDoExtrato(l), resumo })
  if (error) throw error
}

export async function desfazerIgnorado(id: string): Promise<void> {
  const { error } = await supabase.from('conferencias_ignorados').delete().eq('id', id)
  if (error) throw error
}

/** Um processamento de arquivo de conferência, para o log. */
export interface ProcessamentoConferencia {
  id: string
  nome_arquivo: string
  mes_fatura: DataISO | null
  mes_vencimento: DataISO | null
  linhas: number
  conferidos: number
  nao_lancados: number
  nao_no_extrato: number
  ignorados: number
  soma_extrato: number
  criado_em: string
}

export async function registrarProcessamento(nomeArquivo: string, fatura: FaturaCsv, r: ResultadoFatura): Promise<void> {
  const { error } = await supabase.from('conferencias_arquivos').insert({
    nome_arquivo: nomeArquivo || 'arquivo sem nome',
    mes_fatura: fatura.mesFatura,
    mes_vencimento: fatura.mesVencimento,
    linhas: fatura.lancamentos.length,
    conferidos: r.conferidos,
    nao_lancados: r.naoLancados.length,
    nao_no_extrato: r.naoNoExtrato.length,
    ignorados: r.ignorados,
    soma_extrato: r.somaExtratoCentavos,
  })
  if (error) throw error
}

export async function buscarLogConferencias(): Promise<ProcessamentoConferencia[]> {
  const { data, error } = await supabase
    .from('conferencias_arquivos')
    .select('id, nome_arquivo, mes_fatura, mes_vencimento, linhas, conferidos, nao_lancados, nao_no_extrato, ignorados, soma_extrato, criado_em')
    .order('criado_em', { ascending: false })
    .limit(50)
  if (error) throw error
  return ((data ?? []) as unknown as ProcessamentoConferencia[]).map((x) => ({ ...x, soma_extrato: Number(x.soma_extrato) }))
}
