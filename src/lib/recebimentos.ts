// Histórico dos valores recebidos de terceiros (data e descrição opcionais).
import { supabase } from './supabase'
import type { DataISO } from './parcelas'

export interface RecebimentoRegistro {
  id: string
  responsavel_id: string
  valor_centavos: number
  data: DataISO
  descricao: string | null
  origem: 'terceiro' | 'parcela'
  /** Plano de pagamento ao qual o pagamento pertence (abate o plano, sem dar baixa em parcelas). */
  plano_id: string | null
  /** Recebimento anterior ao controle de baixas (migration 0024): não se sabe quais parcelas ele baixou. */
  legado: boolean
}

export async function buscarRecebimentos(): Promise<RecebimentoRegistro[]> {
  const { data, error } = await supabase
    .from('recebimentos')
    .select('id, responsavel_id, valor_centavos, data, descricao, origem, plano_id, baixas:recebimento_baixas(count)')
    .order('data', { ascending: false })
    .order('criado_em', { ascending: false })
    .limit(500)
  if (error) throw error
  type Linha = Omit<RecebimentoRegistro, 'legado'> & { baixas: { count: number }[] }
  return ((data ?? []) as unknown as Linha[]).map(({ baixas, ...r }) => ({
    ...r,
    valor_centavos: Number(r.valor_centavos),
    legado: !(baixas?.[0]?.count > 0),
  }))
}

/**
 * Registra um recebimento de terceiro e dá baixa nas parcelas: na parcela informada ou, sem parcela,
 * nas que vencem primeiro (pela data de pagamento de cada parcela).
 */
export async function registrarRecebimento(r: {
  responsavelId: string
  valor: number
  data: DataISO
  descricao: string | null
  parcelaId?: string | null
}): Promise<{ parcelas: number }> {
  const { data, error } = await supabase.rpc('registrar_recebimento', {
    p_responsavel_id: r.responsavelId,
    p_valor: r.valor,
    p_data: r.data,
    p_descricao: r.descricao?.trim() || null,
    p_parcela_id: r.parcelaId ?? null,
  })
  if (error) throw error
  return { parcelas: Number((data as { parcelas: number }).parcelas) }
}

/** Altera o recebimento: desfaz as baixas que ele fez e baixa de novo com o valor e a data novos. */
export async function alterarRecebimento(id: string, r: { valor: number; data: DataISO; descricao: string | null }): Promise<void> {
  const { error } = await supabase.rpc('alterar_recebimento', { p_id: id, p_valor: r.valor, p_data: r.data, p_descricao: r.descricao?.trim() || null })
  if (error) throw error
}

/** Exclui o recebimento e desfaz as baixas que ele fez. */
export async function excluirRecebimento(id: string): Promise<{ desfeitas: number; legado: boolean }> {
  const { data, error } = await supabase.rpc('excluir_recebimento', { p_id: id })
  if (error) throw error
  const r = data as { desfeitas: number; legado: boolean }
  return { desfeitas: Number(r.desfeitas), legado: !!r.legado }
}

/** Pagamento que abate um plano de pagamento (não dá baixa em parcelas). */
export async function registrarPagamentoPlano(r: { planoId: string; responsavelId: string; valor: number; data: DataISO; descricao: string | null }): Promise<void> {
  const { error } = await supabase.from('recebimentos').insert({
    responsavel_id: r.responsavelId,
    valor_centavos: r.valor,
    data: r.data,
    descricao: r.descricao?.trim() || null,
    origem: 'terceiro',
    plano_id: r.planoId,
  })
  if (error) throw error
}
