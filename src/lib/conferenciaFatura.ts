// Confere o CSV do cartão com os lançamentos (parcelas) do app, pelo final do cartão, pelo valor e pela parcela.
// Vínculos feitos à mão ficam salvos (tabela conferencias_vinculos) e valem nas próximas conferências.
import { supabase } from './supabase'
import type { CartaoFatura, FaturaCsv, LancamentoFatura } from './faturaCsv'
import { formatarDiaMes, somarMesesFatura, type DataISO } from './parcelas'
import { mesVizinho } from './consultas'
import { centavosParaInput, formatarBRL } from './dinheiro'
import { normalizarTexto } from './busca'
import type { SugestaoLancamento } from './mensagem'
import { contaDoFinal } from './cartoes'
import { lojaDoDePara, type DePara } from './deParaLojas'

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
  /** Parcelas do app encontradas no extrato (automaticamente ou por vínculo salvo). */
  appsConferidos: LancamentoApp[]
  /** Cada linha do extrato conferida e a(s) parcela(s) do app com que casou. */
  pares: { linha: LancamentoFatura; apps: LancamentoApp[]; vinculo: boolean }[]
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
  /**
   * Linhas do extrato que batem com a soma de várias parcelas do app da mesma compra
   * (mesmo cartão, data e parcela): compra dividida em partes, cada uma lançada como uma despesa.
   */
  sugestoesDivididas: { linha: LancamentoFatura; apps: LancamentoApp[] }[]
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

/** Final do cartão como o app o conhece: um final extra (cartão novo, virtual) vira o final principal do cartão. */
export type FinalCanonico = (final: string) => string
const semTroca: FinalCanonico = (f) => f

/**
 * Diferenças entre uma linha do extrato e um ou mais lançamentos do app (compra dividida). Vazio = batem.
 * Com vários lançamentos, o valor comparado é a soma.
 */
export function divergencias(l: LancamentoFatura, a: LancamentoApp | LancamentoApp[], canon: FinalCanonico = semTroca): string[] {
  const apps = Array.isArray(a) ? a : [a]
  const motivos: string[] = []
  const soma = apps.reduce((s, x) => s + x.valorCentavos, 0)
  if (l.valorCentavos !== soma) {
    motivos.push(`valor: extrato ${formatarBRL(l.valorCentavos)}, app ${formatarBRL(soma)}${apps.length > 1 ? ` (soma de ${apps.length})` : ''}`)
  }
  const outroCartao = apps.find((x) => canon(l.final) !== x.final)
  if (outroCartao) motivos.push(`cartão: extrato final ${l.final}, app final ${outroCartao.final}`)
  const numeroExtrato = l.parcela?.numero ?? 1
  const totalExtrato = l.parcela?.total ?? 1
  const outraParcela = apps.find((x) => numeroExtrato !== x.numero || totalExtrato !== x.total)
  if (outraParcela) {
    motivos.push(`parcela: extrato ${numeroExtrato}/${totalExtrato}, app ${outraParcela.numero}/${outraParcela.total}`)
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
  canon: FinalCanonico = semTroca,
  recusas: RecusaSalva[] = [],
): ResultadoFatura {
  // Par que a pessoa desfez: o automático não volta a casar essa linha com essa parcela.
  const recusada = (l: LancamentoFatura, a: LancamentoApp) =>
    recusas.some((r) => r.chave_extrato === chaveDoExtrato(l) && r.despesa_id === a.despesaId && r.numero === a.numero)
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
  const appsConferidos: LancamentoApp[] = []
  const pares: ResultadoFatura['pares'] = []

  // Passo 0: vínculos salvos. Uma linha pode estar vinculada a várias parcelas (compra dividida).
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i]
    const chave = chaveDoExtrato(l)
    const vs = vinculos.filter((x) => x.chave_extrato === chave)
    if (vs.length === 0) continue
    const indices = vs
      .map((v) => restantes.findIndex((a) => a.despesaId === v.despesa_id && a.numero === v.numero))
      .filter((x) => x >= 0)
      .sort((x, y) => y - x)
    if (indices.length > 0) {
      linhas.splice(i, 1)
      const casadas = indices.flatMap((x) => restantes.splice(x, 1))
      appsConferidos.push(...casadas)
      pares.push({ linha: l, apps: casadas, vinculo: true })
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
    const i = restantes.findIndex((a) => a.final === canon(l.final) && a.valorCentavos === l.valorCentavos && a.numero === numero && a.total === total && !recusada(l, a))
    if (i >= 0) {
      const [a] = restantes.splice(i, 1)
      appsConferidos.push(a)
      pares.push({ linha: l, apps: [a], vinculo: false })
      conferidos++
      if (a.mesFatura !== mes) emOutraFatura.push({ linha: l, app: a })
    } else pendentes.push(l)
  }

  // Sem par exato: se houver uma única parcela de mesmo número e total com outro valor, é sugerida (a pessoa confirma).
  // Compra dividida: várias parcelas de mesmo número e total, da mesma data, cuja soma é o valor da linha.
  const sugestoes: { linha: LancamentoFatura; app: LancamentoApp }[] = []
  const sugestoesDivididas: { linha: LancamentoFatura; apps: LancamentoApp[] }[] = []
  const usadasEmDivisao = new Set<string>()
  for (const l of pendentes) {
    naoLancados.push(l)
    const { numero, total } = numeroDo(l)
    const candidatas = restantes.filter((a) => a.final === canon(l.final) && a.numero === numero && a.total === total && !usadasEmDivisao.has(a.id) && !recusada(l, a))
    const mesmaData = candidatas.filter((a) => a.data === l.data)
    if (mesmaData.length >= 2 && mesmaData.reduce((s, a) => s + a.valorCentavos, 0) === l.valorCentavos) {
      sugestoesDivididas.push({ linha: l, apps: mesmaData })
      for (const a of mesmaData) usadasEmDivisao.add(a.id)
    } else if (candidatas.length === 1) sugestoes.push({ linha: l, app: candidatas[0] })
  }

  const finaisCsv = new Set([...fatura.cartoes.map((c) => c.final), ...todas.map((l) => l.final)])
  const finaisSemCadastro = [...finaisCsv].filter((f) => f && !finaisCadastrados.has(f)).sort()
  // Parcelas de outras faturas que sobraram não são divergência desta fatura.
  const daFatura = lancApp.filter((a) => a.mesFatura === mes)

  return {
    conferidos,
    appsConferidos,
    pares: pares.sort((a, b) => b.linha.data.localeCompare(a.linha.data)),
    vinculadosSalvos,
    ignorados,
    naoLancados,
    sugestoes,
    sugestoesDivididas,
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
  contas: { id: string; nome: string; ultimos_digitos?: string | null; finais_extras?: string[] | null; dia_vencimento: number | null }[],
): string[] {
  const avisos: string[] = []
  for (const c of cartoes) {
    if (!c.vencimento) continue
    const conta = contaDoFinal(contas, c.final)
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

/**
 * Grava o vínculo de uma linha do extrato com uma ou mais parcelas do app (compra dividida).
 * Uma parcela só pode estar em um vínculo, e a linha perde os vínculos antigos: são substituídos.
 */
export async function salvarVinculo(v: { chave: string; apps: LancamentoApp[]; divergente: boolean; resumo: string }): Promise<void> {
  const { error: e1 } = await supabase.from('conferencias_vinculos').delete().eq('chave_extrato', v.chave)
  if (e1) throw e1
  for (const a of v.apps) {
    const { error: e2 } = await supabase.from('conferencias_vinculos').delete().eq('despesa_id', a.despesaId).eq('numero', a.numero)
    if (e2) throw e2
  }
  const { error } = await supabase.from('conferencias_vinculos').insert(
    v.apps.map((a) => ({ chave_extrato: v.chave, despesa_id: a.despesaId, numero: a.numero, divergente: v.divergente, resumo: v.resumo })),
  )
  if (error) throw error
}

/** Par automático que a pessoa desfez (não é para casar de novo). */
export interface RecusaSalva {
  id: string
  chave_extrato: string
  despesa_id: string
  numero: number
  resumo: string
}

export async function buscarRecusas(): Promise<RecusaSalva[]> {
  const { data, error } = await supabase.from('conferencias_recusas').select('id, chave_extrato, despesa_id, numero, resumo').order('criado_em', { ascending: false })
  if (error) throw error
  return (data ?? []) as RecusaSalva[]
}

/** Recusa o par automático: a linha volta a ficar sem par, e a parcela volta para a lista de lançamentos sem extrato. */
export async function recusarPar(l: LancamentoFatura, apps: LancamentoApp[]): Promise<void> {
  const linhas = apps.map((a) => ({
    chave_extrato: chaveDoExtrato(l),
    despesa_id: a.despesaId,
    numero: a.numero,
    resumo: resumoDoVinculo(l, a),
  }))
  const { error } = await supabase.from('conferencias_recusas').insert(linhas)
  if (error) throw error
}

export async function desfazerRecusa(id: string): Promise<void> {
  const { error } = await supabase.from('conferencias_recusas').delete().eq('id', id)
  if (error) throw error
}

/** Desfaz o vínculo da linha do extrato (com todas as parcelas a que ela estava vinculada). */
export async function desfazerVinculo(chave: string): Promise<void> {
  const { error } = await supabase.from('conferencias_vinculos').delete().eq('chave_extrato', chave)
  if (error) throw error
}

/** Vínculos salvos agrupados pela linha do extrato (uma linha pode ter várias parcelas). */
export function agruparVinculos(vinculos: VinculoSalvo[]): { chave: string; resumo: string; divergente: boolean; parcelas: number }[] {
  const grupos = new Map<string, { chave: string; resumo: string; divergente: boolean; parcelas: number }>()
  for (const v of vinculos) {
    const g = grupos.get(v.chave_extrato)
    if (g) {
      g.parcelas++
      g.divergente ||= v.divergente
    } else grupos.set(v.chave_extrato, { chave: v.chave_extrato, resumo: v.resumo, divergente: v.divergente, parcelas: 1 })
  }
  // Mais recentes primeiro, pela data da compra no extrato (vem na chave); na mesma data, pelo texto.
  const data = (chave: string) => chave.split('|')[1] ?? ''
  return [...grupos.values()].sort((a, b) => data(b.chave).localeCompare(data(a.chave)) || a.resumo.localeCompare(b.resumo))
}

/** Texto curto de um lançamento do app (loja, parcela e valor). */
export function rotuloApp(a: LancamentoApp): string {
  return `${a.loja ?? 'sem loja'}${a.total > 1 ? ` (${a.numero}/${a.total})` : ''} · ${formatarBRL(a.valorCentavos)}`
}

/** Texto curto do vínculo, para a lista de vínculos salvos. */
export function resumoDoVinculo(l: LancamentoFatura, a: LancamentoApp | LancamentoApp[]): string {
  const apps = Array.isArray(a) ? a : [a]
  const parteExtrato = `${formatarDiaMes(l.data)} ${l.descricao}${l.parcela ? ` (${l.parcela.numero}/${l.parcela.total})` : ''} · final ${l.final} · ${formatarBRL(l.valorCentavos)}`
  return `${parteExtrato} ↔ ${apps.map(rotuloApp).join(' + ')}`
}

/**
 * Parcelas do app que parecem uma compra dividida (mesmo cartão, data e parcela, em despesas diferentes),
 * para oferecer o vínculo de uma linha do extrato com todas de uma vez.
 */
export function comprasDivididas(apps: LancamentoApp[]): LancamentoApp[][] {
  const grupos = new Map<string, LancamentoApp[]>()
  for (const a of apps) {
    const k = [a.final, a.data, a.numero, a.total].join('|')
    grupos.set(k, [...(grupos.get(k) ?? []), a])
  }
  return [...grupos.values()].filter((g) => g.length >= 2 && new Set(g.map((a) => a.despesaId)).size === g.length)
}

/**
 * Sugestão para lançar uma linha do extrato que não está no app.
 * Em compra parcelada, o valor total é estimado pela parcela (parcela × total) e a quantidade de parcelas é a do extrato.
 */
export function lancamentoParaSugestao(
  l: LancamentoFatura,
  contas: { id: string; ultimos_digitos?: string | null; finais_extras?: string[] | null; forma_pagamento_id: string }[],
  mesFatura: DataISO,
  dePara?: DePara,
): SugestaoLancamento {
  const avisos: string[] = []
  const conta = contaDoFinal(contas, l.final)
  if (!conta) avisos.push(`Cartão final ${l.final} não cadastrado: escolha a forma e a conta.`)
  const total = l.parcela?.total ?? 1
  // A parcela desta linha cai em mesFatura; a 1ª parcela, n−1 meses antes.
  const numero = l.parcela?.numero ?? 1
  const primeiraFatura = somarMesesFatura(mesFatura, -(numero - 1))
  if (l.parcela) avisos.push(`Parcela ${numero} de ${total}: total estimado pela parcela. 1ª fatura preenchida pelo extrato (${primeiraFatura.slice(0, 7)}).`)
  return {
    valorTexto: centavosParaInput(l.valorCentavos * total),
    data: l.data,
    loja: lojaDoDePara(dePara, l.descricao) ?? l.descricao,
    lojaOrigem: l.descricao,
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

/**
 * Grava a situação das parcelas nesta conferência: conferidas (achadas no extrato) e não conferidas
 * (da fatura, mas fora do extrato). A listagem de despesas mostra essa situação.
 */
export async function registrarSituacaoParcelas(r: ResultadoFatura): Promise<void> {
  const linha = (a: LancamentoApp, conferida: boolean) => ({ despesa_id: a.despesaId, numero: a.numero, mes_fatura: a.mesFatura, conferida, atualizado_em: new Date().toISOString() })
  const linhas = [...r.appsConferidos.map((a) => linha(a, true)), ...r.naoNoExtrato.map((a) => linha(a, false))]
  if (linhas.length === 0) return
  const { error } = await supabase.from('conferencias_parcelas').upsert(linhas, { onConflict: 'familia_id,despesa_id,numero' })
  if (error) throw error
}

/** Situação na conferência de fatura das parcelas dos meses de fatura informados, por "despesa_id|numero". */
export async function buscarSituacaoParcelas(meses: DataISO[]): Promise<Map<string, boolean>> {
  const m = new Map<string, boolean>()
  if (meses.length === 0) return m
  const { data, error } = await supabase.from('conferencias_parcelas').select('despesa_id, numero, conferida').in('mes_fatura', meses).limit(10000)
  if (error) throw error
  for (const r of (data ?? []) as { despesa_id: string; numero: number; conferida: boolean }[]) m.set(`${r.despesa_id}|${r.numero}`, r.conferida)
  return m
}

/** Apaga o histórico de processamentos anteriores à data. Devolve quantos foram apagados. */
export async function limparLogConferencias(antesDe: DataISO): Promise<number> {
  const { data, error } = await supabase.from('conferencias_arquivos').delete().lt('criado_em', `${antesDe}T00:00:00`).select('id')
  if (error) throw error
  return (data ?? []).length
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

/** Linhas do extrato vinculadas a esta despesa (chaves). */
export async function buscarChavesVinculoDaDespesa(despesaId: string): Promise<string[]> {
  const { data, error } = await supabase.from('conferencias_vinculos').select('chave_extrato').eq('despesa_id', despesaId)
  if (error) throw error
  return [...new Set((data ?? []).map((r) => r.chave_extrato as string))]
}

/** Desfaz os vínculos das linhas do extrato informadas (com todas as parcelas ligadas a elas). */
export async function desfazerVinculosDaDespesa(chaves: string[]): Promise<void> {
  if (chaves.length === 0) return
  const { error } = await supabase.from('conferencias_vinculos').delete().in('chave_extrato', chaves)
  if (error) throw error
}

/** Arquivo de conferência guardado no banco (o mais recente vale). */
export interface ArquivoConferencia {
  id: string
  nome_arquivo: string
  conteudo: string
  criado_em: string
}

export async function buscarUltimoArquivoConferencia(): Promise<ArquivoConferencia | null> {
  const { data, error } = await supabase
    .from('conferencias_csv')
    .select('id, nome_arquivo, conteudo, criado_em')
    .order('criado_em', { ascending: false })
    .limit(1)
  if (error) throw error
  return (data?.[0] as ArquivoConferencia | undefined) ?? null
}

export async function salvarArquivoConferencia(nome: string, conteudo: string): Promise<{ id: string }> {
  const { data, error } = await supabase
    .from('conferencias_csv')
    .insert({ nome_arquivo: nome || 'arquivo sem nome', conteudo })
    .select('id')
    .single()
  if (error) throw error
  return { id: (data as { id: string }).id }
}
