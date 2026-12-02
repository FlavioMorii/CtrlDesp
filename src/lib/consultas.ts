import { parseISO, somarMeses, toISO, ultimoDiaDoMes, type DataISO } from './parcelas'
import { normalizarTexto } from './busca'
import { supabase } from './supabase'
import type { DespesaServidor, PayloadDespesa, Responsavel } from './tipos'

export interface RateioParcela {
  responsavel_id: string
  valor_centavos: number
  recebido_em: DataISO | null
}

export interface LinhaParcela {
  id: string
  numero: number
  valor_centavos: number
  data_competencia: DataISO
  data_desembolso: DataISO
  mes_fatura: DataISO | null
  despesa: DespesaServidor
  parcela_rateios: RateioParcela[]
}

export type Visao = 'competencia' | 'desembolso'

export function intervaloDoMes(mes: DataISO): { ini: DataISO; fim: DataISO } {
  const { a, m } = parseISO(mes)
  return { ini: toISO(a, m, 1), fim: toISO(a, m, ultimoDiaDoMes(a, m)) }
}

export function mesVizinho(mes: DataISO, n: number): DataISO {
  const { a, m } = parseISO(mes)
  const r = somarMeses(a, m, n)
  return toISO(r.a, r.m, 1)
}

/** Parcelas do mês pela data de competência ou de desembolso, com a despesa e os rateios. */
export async function buscarParcelasDoMes(visao: Visao, mes: DataISO): Promise<LinhaParcela[]> {
  const { ini, fim } = intervaloDoMes(mes)
  const coluna = visao === 'competencia' ? 'data_competencia' : 'data_desembolso'
  const { data, error } = await supabase
    .from('parcelas')
    .select('id, numero, valor_centavos, data_competencia, data_desembolso, mes_fatura, despesa:despesas!inner(*), parcela_rateios(responsavel_id, valor_centavos, recebido_em)')
    .gte(coluna, ini)
    .lte(coluna, fim)
    .order(coluna, { ascending: false })
    .limit(5000)
  if (error) throw error
  return data as unknown as LinhaParcela[]
}

export interface FiltroValor {
  /** "meus" = só responsáveis do tipo família; "cheio" = valor total. */
  soma: 'meus' | 'cheio'
  responsavelId: string | null
}

/** Valor de uma parcela segundo a visão escolhida (meus gastos / valor cheio / responsável). */
export function valorConsiderado(p: LinhaParcela, filtro: FiltroValor, tipos: Map<string, Responsavel['tipo']>): number {
  if (filtro.soma === 'cheio' && !filtro.responsavelId) return p.valor_centavos
  return p.parcela_rateios
    .filter((r) => (filtro.soma === 'cheio' || tipos.get(r.responsavel_id) === 'familia') && (!filtro.responsavelId || r.responsavel_id === filtro.responsavelId))
    .reduce((s, r) => s + r.valor_centavos, 0)
}

export interface DespesaCompleta {
  despesa: DespesaServidor
  rateios: { responsavel_id: string; valor_centavos: number }[]
  recebidos: number
}

export async function buscarDespesa(id: string): Promise<DespesaCompleta | null> {
  const { data, error } = await supabase
    .from('despesas')
    .select('*, despesa_rateios(responsavel_id, valor_centavos), parcelas(id, parcela_rateios(recebido_em, recebido_centavos))')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const { despesa_rateios, parcelas, ...despesa } = data as DespesaServidor & {
    despesa_rateios: { responsavel_id: string; valor_centavos: number }[]
    parcelas: { id: string; parcela_rateios: { recebido_em: string | null; recebido_centavos: number }[] }[]
  }
  // Conta as parcelas com algum valor recebido (total ou parcial).
  const recebidos = parcelas.flatMap((p) => p.parcela_rateios).filter((r) => r.recebido_em || Number(r.recebido_centavos) > 0).length
  return { despesa, rateios: despesa_rateios, recebidos }
}

/** Payload parcial (sem parcelas) a partir do servidor, para alimentar o formulário de edição. */
export function despesaParaPayload(d: DespesaCompleta): PayloadDespesa {
  const x = d.despesa
  return {
    id: x.id,
    atualizado_em_esperado: x.atualizado_em,
    data: x.data,
    valor_centavos: Number(x.valor_centavos),
    forma_pagamento_id: x.forma_pagamento_id,
    conta_id: x.conta_id,
    grupo_id: x.grupo_id,
    subgrupo_id: x.subgrupo_id,
    loja: x.loja,
    descricao: x.descricao,
    qtd_parcelas: x.qtd_parcelas,
    primeira_fatura: x.primeira_fatura,
    fatura_confirmada: x.fatura_confirmada,
    fatura_alterada_manual: x.fatura_alterada_manual,
    evento_id: x.evento_id ?? null,
    compra_id: x.compra_id ?? null,
    rateios: d.rateios.map((r) => ({ responsavel_id: r.responsavel_id, valor_centavos: Number(r.valor_centavos) })),
    parcelas: [],
  }
}

export interface ItemAReceber {
  parcela_id: string
  responsavel_id: string
  valor_centavos: number
  recebido_em: DataISO | null
  /** Quanto já foi recebido deste rateio (pode ser parcial). */
  recebido_centavos: number
  parcela: {
    numero: number
    data_desembolso: DataISO
    mes_fatura: DataISO | null
    despesa: { id: string; data: DataISO; loja: string | null; descricao: string | null; qtd_parcelas: number; conta_id: string | null; grupo_id: string; subgrupo_id: string; compra_id: string | null }
  }
}

export async function buscarAReceber(incluirRecebidos: boolean): Promise<ItemAReceber[]> {
  let q = supabase
    .from('parcela_rateios')
    .select('parcela_id, responsavel_id, valor_centavos, recebido_em, recebido_centavos, responsavel:responsaveis!inner(tipo), parcela:parcelas!inner(numero, data_desembolso, mes_fatura, despesa:despesas!inner(id, data, loja, descricao, qtd_parcelas, conta_id, grupo_id, subgrupo_id, compra_id))')
    .eq('responsavel.tipo', 'terceiro')
    .limit(10000)
  if (!incluirRecebidos) q = q.is('recebido_em', null)
  const { data, error } = await q
  if (error) throw error
  return data as unknown as ItemAReceber[]
}

export async function marcarRecebido(responsavelId: string, parcelaIds: string[], data: DataISO | null) {
  const { error } = await supabase.from('parcela_rateios').update({ recebido_em: data }).eq('responsavel_id', responsavelId).in('parcela_id', parcelaIds)
  if (error) throw error
}

export interface DespesaBuscada {
  id: string
  data: DataISO
  valor_centavos: number
  loja: string | null
  descricao: string | null
  qtd_parcelas: number
  forma_pagamento_id: string
  conta_id: string | null
  grupo_id: string
  subgrupo_id: string
  atualizado_em: string
}

/** Limite de resultados devolvido pelo banco (ver buscar_despesas, migration 0010). */
export const LIMITE_BUSCA = 200

/** Busca em todo o histórico (ou no período informado) por termos na loja e na descrição. */
export async function buscarHistorico(termo: string, ini: DataISO | null, fim: DataISO | null): Promise<DespesaBuscada[]> {
  const termos = normalizarTexto(termo).split(' ').filter(Boolean)
  const { data, error } = await supabase.rpc('buscar_despesas', { p_termos: termos, p_ini: ini, p_fim: fim, p_limite: LIMITE_BUSCA })
  if (error) throw error
  return (data as DespesaBuscada[]).map((d) => ({ ...d, valor_centavos: Number(d.valor_centavos) }))
}

/** Quanto ainda falta receber deste item (0 se já foi recebido por completo). */
export function valorEmAberto(i: { valor_centavos: number; recebido_centavos: number; recebido_em: DataISO | null }): number {
  if (i.recebido_em) return 0
  return Math.max(0, Number(i.valor_centavos) - Number(i.recebido_centavos))
}

/** Recebe um valor numa parcela específica (parcial ou total). */
export async function receberItem(parcelaId: string, responsavelId: string, valor: number, data: DataISO) {
  const { error } = await supabase.rpc('receber_item', { p_parcela_id: parcelaId, p_responsavel_id: responsavelId, p_valor: valor, p_data: data })
  if (error) throw error
}

/** Recebe um valor de um terceiro e dá baixa nas parcelas em aberto, das compras mais antigas. */
export async function receberDeTerceiro(responsavelId: string, valor: number, data: DataISO): Promise<{ recebido: number; parcelas: number }> {
  const { data: r, error } = await supabase.rpc('receber_de_terceiro', { p_responsavel_id: responsavelId, p_valor: valor, p_data: data })
  if (error) throw error
  return r as { recebido: number; parcelas: number }
}
