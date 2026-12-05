// Conferência do saldo de uma conta (ex.: tag de pedágio) contra o extrato.
import { supabase } from './supabase'
import type { DataISO } from './parcelas'

export interface EntradaConferencia {
  /** Saldo da conferência anterior (informado pelo extrato). */
  saldoAnteriorCentavos: number
  /** Soma dos lançamentos de consumo da conta entre as duas datas. */
  consumoCentavos: number
  /** Soma das recargas lançadas para esta conta (conta de destino) entre as duas datas. */
  entradasCentavos?: number
  /** Saldo informado agora, pelo extrato. */
  saldoInformadoCentavos: number
}

export interface ResultadoConferencia {
  saldoEsperadoCentavos: number
  /** Informado − esperado. Positivo: entrou mais do que foi lançado (ex.: recarga não lançada). Negativo: saiu mais (ex.: pedágio sem lançar). */
  diferencaCentavos: number
  situacao: 'confere' | 'entrou' | 'saiu'
}

export function conferir(e: EntradaConferencia): ResultadoConferencia {
  const esperado = e.saldoAnteriorCentavos + (e.entradasCentavos ?? 0) - e.consumoCentavos
  const diferenca = e.saldoInformadoCentavos - esperado
  const situacao = Math.abs(diferenca) < 1 ? 'confere' : diferenca > 0 ? 'entrou' : 'saiu'
  return { saldoEsperadoCentavos: esperado, diferencaCentavos: diferenca, situacao }
}

export interface ConferenciaSalva {
  id: string
  data: DataISO
  saldo_centavos: number
}

/** Última conferência da conta (a de data mais recente). */
export async function ultimaConferencia(contaId: string): Promise<ConferenciaSalva | null> {
  const { data, error } = await supabase
    .from('conferencias_saldo')
    .select('id, data, saldo_centavos')
    .eq('conta_id', contaId)
    .order('data', { ascending: false })
    .order('criado_em', { ascending: false })
    .limit(1)
  if (error) throw error
  const r = data?.[0]
  return r ? { id: r.id, data: r.data as DataISO, saldo_centavos: Number(r.saldo_centavos) } : null
}

/** Soma dos lançamentos da conta com data > ini e <= fim. */
export async function consumoDaConta(contaId: string, ini: DataISO, fim: DataISO): Promise<number> {
  const { data, error } = await supabase
    .from('despesas')
    .select('valor_centavos')
    .eq('conta_id', contaId)
    .gt('data', ini)
    .lte('data', fim)
  if (error) throw error
  return (data ?? []).reduce((s, r) => s + Number(r.valor_centavos), 0)
}

/** Soma das recargas cuja conta de destino é esta conta, com data > ini e <= fim. */
export async function entradasDaConta(contaId: string, ini: DataISO, fim: DataISO): Promise<number> {
  const { data, error } = await supabase
    .from('despesas')
    .select('valor_centavos')
    .eq('conta_destino_id', contaId)
    .gt('data', ini)
    .lte('data', fim)
  if (error) throw error
  return (data ?? []).reduce((s, r) => s + Number(r.valor_centavos), 0)
}

export async function salvarConferencia(contaId: string, data: DataISO, saldoCentavos: number): Promise<void> {
  const { error } = await supabase.from('conferencias_saldo').insert({ conta_id: contaId, data, saldo_centavos: saldoCentavos })
  if (error) throw error
}
