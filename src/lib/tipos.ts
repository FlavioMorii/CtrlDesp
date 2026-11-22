import type { DataISO } from './parcelas'
import type { Rateio } from './rateio'

/** "credito": parcelável, com fatura (fechamento/vencimento nas contas). "avista": desembolso na data da compra. */
export type TipoForma = 'credito' | 'avista'
export type TipoResponsavel = 'familia' | 'terceiro'

export interface FormaPagamento {
  id: string
  familia_id: string
  nome: string
  tipo: TipoForma
  exige_conta: boolean
  ordem: number
  ativo: boolean
}

/** Conta é filha de uma forma de pagamento. */
export interface Conta {
  id: string
  familia_id: string
  forma_pagamento_id: string
  nome: string
  dia_fechamento: number | null
  dia_vencimento: number | null
  margem_alerta_dias: number
  ativa: boolean
}

export interface Grupo {
  id: string
  familia_id: string
  nome: string
  ativo: boolean
}

export interface Subgrupo {
  id: string
  grupo_id: string
  nome: string
  ativo: boolean
}

export interface Responsavel {
  id: string
  familia_id: string
  nome: string
  tipo: TipoResponsavel
  ativo: boolean
}

export interface Perfil {
  id: string
  familia_id: string
  nome: string
  responsavel_padrao_id: string | null
}

export interface ParcelaPayload {
  numero: number
  valor_centavos: number
  data_competencia: DataISO
  data_desembolso: DataISO
  mes_fatura: DataISO | null
  rateios: Rateio[]
}

/** Exatamente o que é enviado para a função `salvar_despesa` do banco. */
export interface PayloadDespesa {
  id: string
  atualizado_em_esperado: string | null
  data: DataISO
  valor_centavos: number
  forma_pagamento_id: string
  conta_id: string | null
  grupo_id: string
  subgrupo_id: string
  loja: string | null
  descricao: string | null
  qtd_parcelas: number
  primeira_fatura: DataISO | null
  fatura_confirmada: boolean
  fatura_alterada_manual: boolean
  rateios: Rateio[]
  parcelas: ParcelaPayload[]
}

export interface DespesaServidor {
  id: string
  familia_id: string
  usuario_id: string
  data: DataISO
  valor_centavos: number
  forma_pagamento_id: string
  conta_id: string | null
  grupo_id: string
  subgrupo_id: string
  loja: string | null
  descricao: string | null
  qtd_parcelas: number
  primeira_fatura: DataISO | null
  fatura_confirmada: boolean
  fatura_alterada_manual: boolean
  criado_em: string
  atualizado_em: string
}

export const TIPOS_FORMA: { valor: TipoForma; rotulo: string; descricao: string }[] = [
  { valor: 'credito', rotulo: 'Crédito', descricao: 'Parcelável; cai na fatura do cartão (fechamento e vencimento)' },
  { valor: 'avista', rotulo: 'À vista', descricao: 'Sai da conta na data da compra' },
]

export function ordenarFormas<T extends { ordem: number; nome: string }>(formas: T[]): T[] {
  return [...formas].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'))
}
