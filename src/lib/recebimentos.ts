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
}

export async function buscarRecebimentos(): Promise<RecebimentoRegistro[]> {
  const { data, error } = await supabase
    .from('recebimentos')
    .select('id, responsavel_id, valor_centavos, data, descricao, origem')
    .order('data', { ascending: false })
    .order('criado_em', { ascending: false })
    .limit(500)
  if (error) throw error
  return ((data ?? []) as unknown as RecebimentoRegistro[]).map((r) => ({ ...r, valor_centavos: Number(r.valor_centavos) }))
}

export async function registrarRecebimento(r: {
  responsavelId: string
  valor: number
  data: DataISO
  descricao: string | null
  origem: 'terceiro' | 'parcela'
}): Promise<void> {
  const { error } = await supabase.from('recebimentos').insert({
    responsavel_id: r.responsavelId,
    valor_centavos: r.valor,
    data: r.data,
    descricao: r.descricao?.trim() || null,
    origem: r.origem,
  })
  if (error) throw error
}
