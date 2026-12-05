// Plano de pagamento combinado com um terceiro, para acompanhar o que ele já pagou.
// O cronograma não é gravado: é calculado a partir do plano e dos pagamentos registrados.
import { supabase } from './supabase'
import { dataNoMes, dividirValor, parseISO, somarMeses, toISO, type DataISO } from './parcelas'

export interface PlanoRecebimento {
  id: string
  responsavel_id: string
  /** Compra coberta pelo plano (planos novos). Nulo nos planos antigos, que valem para o terceiro inteiro. */
  compra_id: string | null
  descricao: string | null
  valor_total_centavos: number
  parcelas: number
  primeira_data: DataISO
}

export interface PagamentoRegistrado {
  valor_centavos: number
  data: DataISO
}

export type SituacaoParcela = 'pago' | 'parcial' | 'atrasado' | 'a vencer'

export interface LinhaCronograma {
  numero: number
  data: DataISO
  valor_centavos: number
  pago_centavos: number
  situacao: SituacaoParcela
}

export interface Acompanhamento {
  linhas: LinhaCronograma[]
  pagoCentavos: number
  totalCentavos: number
  /** Parcelas com o vencimento passado e ainda não pagas por completo. */
  atrasadas: number
}

/**
 * Aplica os pagamentos às parcelas em ordem de data (o primeiro pagamento quita a primeira parcela, e assim por diante).
 * Só contam pagamentos a partir do mês anterior à primeira parcela: pagamentos antigos não entram no plano.
 */
export function montarAcompanhamento(plano: PlanoRecebimento, pagamentos: PagamentoRegistrado[], hoje: DataISO, desdeInicio = true): Acompanhamento {
  const { a: pa, m: pm } = parseISO(plano.primeira_data)
  const inicio = (() => { const r = somarMeses(pa, pm, -1); return toISO(r.a, r.m, 1) })()
  const valores = dividirValor(plano.valor_total_centavos, plano.parcelas)
  const pagos = pagamentos
    .filter((p) => !desdeInicio || p.data >= inicio)
    .sort((x, y) => x.data.localeCompare(y.data))
  const pagoTotal = pagos.reduce((s, p) => s + p.valor_centavos, 0)

  // Pagamentos que sobram além do plano não são distribuídos (ficam fora do cronograma).
  let restante = pagoTotal
  const linhas: LinhaCronograma[] = valores.map((valor, i) => {
    const pago = Math.min(Math.max(restante, 0), valor)
    restante -= pago
    const { a, m } = somarMeses(pa, pm, i)
    const data = dataNoMes(a, m, parseISO(plano.primeira_data).d)
    const situacao: SituacaoParcela = pago >= valor ? 'pago' : pago > 0 ? 'parcial' : data < hoje ? 'atrasado' : 'a vencer'
    return { numero: i + 1, data, valor_centavos: valor, pago_centavos: pago, situacao }
  })

  return {
    linhas,
    pagoCentavos: Math.min(pagoTotal, plano.valor_total_centavos),
    totalCentavos: plano.valor_total_centavos,
    atrasadas: linhas.filter((l) => l.situacao === 'atrasado' || (l.situacao === 'parcial' && l.data < hoje)).length,
  }
}

export async function buscarPlanos(): Promise<PlanoRecebimento[]> {
  const { data, error } = await supabase
    .from('planos_recebimento')
    .select('id, responsavel_id, compra_id, descricao, valor_total_centavos, parcelas, primeira_data')
    .order('criado_em', { ascending: true })
  if (error) throw error
  return ((data ?? []) as unknown as PlanoRecebimento[]).map((p) => ({ ...p, valor_total_centavos: Number(p.valor_total_centavos) }))
}

export async function criarPlano(p: { responsavelId: string; descricao: string | null; valorTotal: number; parcelas: number; primeiraData: DataISO }): Promise<void> {
  const { error } = await supabase.from('planos_recebimento').insert({
    responsavel_id: p.responsavelId,
    descricao: p.descricao?.trim() || null,
    valor_total_centavos: p.valorTotal,
    parcelas: p.parcelas,
    primeira_data: p.primeiraData,
  })
  if (error) throw error
}

export async function excluirPlano(id: string): Promise<void> {
  const { error } = await supabase.from('planos_recebimento').delete().eq('id', id)
  if (error) throw error
}

export async function atualizarPlano(id: string, p: { descricao: string | null; valorTotal: number; parcelas: number; primeiraData: DataISO }): Promise<void> {
  const { error } = await supabase
    .from('planos_recebimento')
    .update({
      descricao: p.descricao?.trim() || null,
      valor_total_centavos: p.valorTotal,
      parcelas: p.parcelas,
      primeira_data: p.primeiraData,
    })
    .eq('id', id)
  if (error) throw error
}

/** Chave da compra de uma despesa: a compra (quando é dividida em partes) ou a própria despesa. */
export function chaveCompra(d: { id: string; compra_id?: string | null }): string {
  return d.compra_id ?? d.id
}

/** Itens (parcelas) de um terceiro que ficam fora da lista porque a compra tem plano: o plano os substitui. */
export function semCompraComPlano<T extends { responsavel_id: string; parcela: { despesa: { id: string; compra_id?: string | null } } }>(
  itens: T[],
  planos: { responsavel_id: string; compra_id: string | null }[],
): T[] {
  return itens.filter((i) => !planos.some((p) => p.compra_id !== null && p.responsavel_id === i.responsavel_id && p.compra_id === chaveCompra(i.parcela.despesa)))
}

/** Cria um plano para uma compra, levando para ele os pagamentos escolhidos (que deixam de dar baixa nas parcelas). */
export async function criarPlanoCompra(p: {
  responsavelId: string
  compraId: string
  descricao: string | null
  valorTotal: number
  parcelas: number
  primeiraData: DataISO
  recebimentoIds: string[]
}): Promise<void> {
  const { error } = await supabase.rpc('criar_plano_compra', {
    p_responsavel_id: p.responsavelId,
    p_compra_id: p.compraId,
    p_descricao: p.descricao?.trim() || null,
    p_valor: p.valorTotal,
    p_parcelas: p.parcelas,
    p_primeira: p.primeiraData,
    p_recebimentos: p.recebimentoIds,
  })
  if (error) throw error
}

/** Exclui o plano, desde que nenhum pagamento esteja nele (os pagamentos devem ser removidos antes). */
export async function excluirPlanoCompra(id: string): Promise<void> {
  const { count, error: e1 } = await supabase.from('recebimentos').select('id', { count: 'exact', head: true }).eq('plano_id', id)
  if (e1) throw e1
  if ((count ?? 0) > 0) throw new Error('Remova os pagamentos deste plano antes de excluí-lo.')
  const { error } = await supabase.from('planos_recebimento').delete().eq('id', id)
  if (error) throw error
}
