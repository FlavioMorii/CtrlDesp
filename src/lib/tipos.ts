import type { DataISO } from './parcelas'
import type { Rateio } from './rateio'

/** "credito": parcelável, com fatura (fechamento/vencimento nas contas). "avista": desembolso na data da compra. */
export type TipoForma = 'credito' | 'avista'
export type TipoResponsavel = 'familia' | 'terceiro'

export interface FormaPagamento {
  id: string
  familia_id: string
  nome: string
  /** Até 3 caracteres; opcional. */
  sigla?: string | null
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
  sigla?: string | null
  dia_fechamento: number | null
  dia_vencimento: number | null
  margem_alerta_dias: number
  ativa: boolean
  /** Cartão adicional: id do cartão titular (mesma forma). Null = titular ou conta comum. */
  titular_id?: string | null
  /** Últimos 4 dígitos do cartão (ajuda a casar a mensagem do banco). */
  ultimos_digitos?: string | null
  /** Outros finais do mesmo cartão (cartão reemitido com outro número, cartão virtual). */
  finais_extras?: string[] | null
}

export interface Grupo {
  id: string
  familia_id: string
  nome: string
  sigla?: string | null
  ativo: boolean
  /** Falso para transferências (ex.: recarga de tag): ficam fora dos totais de gastos. */
  conta_como_gasto?: boolean
}

export interface Evento {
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
  evento_id?: string | null
  /** Liga as partes de uma compra paga em mais de uma forma (ex.: cartão + vale). */
  compra_id?: string | null
  /** Só em transferências (grupo que não é gasto): conta/tag que recebeu o valor (ex.: recarga de tag). */
  conta_destino_id?: string | null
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
  evento_id: string | null
  compra_id?: string | null
  conta_destino_id?: string | null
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

/** Texto do botão no lançamento: a sigla (se existir e o modo siglas estiver ligado) ou o nome. */
export function rotulo(item: { nome: string; sigla?: string | null }, usarSigla: boolean): string {
  return usarSigla && item.sigla ? item.sigla : item.nome
}

/** Normaliza a sigla digitada: sem espaços nas pontas, maiúscula, até 3 caracteres; vazia vira null. */
export function normalizarSigla(texto: string): string | null {
  const s = texto.trim().toUpperCase().slice(0, 3)
  return s === '' ? null : s
}
