// Regras de parcelas e faturas (ESPECIFICACAO.md §5).
// Todas as datas são strings ISO "AAAA-MM-DD" e a aritmética é feita sem fuso horário,
// para que o resultado seja o mesmo em qualquer aparelho.

export type DataISO = string

export interface CartaoConfig {
  dia_fechamento: number
  dia_vencimento: number
  margem_alerta_dias?: number
}

export interface InfoFatura {
  /** 1º dia do mês do vencimento, que identifica a fatura. Ex.: "2027-01-01" = "jan/27". */
  mesFatura: DataISO
  /** Data de fechamento desta fatura. */
  fechamento: DataISO
  /** Data de vencimento desta fatura. */
  vencimento: DataISO
}

export interface ParcelaCalculada {
  numero: number
  valor_centavos: number
  data_competencia: DataISO
  data_desembolso: DataISO
  mes_fatura: DataISO | null
}

// ---------------------------------------------------------------------------
// Utilitários de data
// ---------------------------------------------------------------------------

interface AMD {
  a: number
  m: number // 1..12
  d: number
}

export function parseISO(data: DataISO): AMD {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data)
  if (!m) throw new Error(`Data inválida: ${data}`)
  return { a: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

export function toISO(a: number, m: number, d: number): DataISO {
  return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function ultimoDiaDoMes(a: number, m: number): number {
  return new Date(Date.UTC(a, m, 0)).getUTCDate()
}

/** Data com o dia informado; se o dia não existir no mês, usa o último dia do mês. */
export function dataNoMes(a: number, m: number, dia: number): DataISO {
  return toISO(a, m, Math.min(dia, ultimoDiaDoMes(a, m)))
}

/** Soma meses a (ano, mês), retornando o novo (ano, mês). */
export function somarMeses(a: number, m: number, n: number): { a: number; m: number } {
  const total = a * 12 + (m - 1) + n
  return { a: Math.floor(total / 12), m: (((total % 12) + 12) % 12) + 1 }
}

/** Soma meses a um "mês de fatura" (1º dia do mês). */
export function somarMesesFatura(mesFatura: DataISO, n: number): DataISO {
  const { a, m } = parseISO(mesFatura)
  const r = somarMeses(a, m, n)
  return toISO(r.a, r.m, 1)
}

function diasDesdeEpoca(data: DataISO): number {
  const { a, m, d } = parseISO(data)
  return Date.UTC(a, m - 1, d) / 86_400_000
}

/** Diferença em dias (b − a). */
export function diferencaDias(a: DataISO, b: DataISO): number {
  return diasDesdeEpoca(b) - diasDesdeEpoca(a)
}

/** Hoje no fuso local do aparelho, como "AAAA-MM-DD". */
export function hojeISO(): DataISO {
  const h = new Date()
  return toISO(h.getFullYear(), h.getMonth() + 1, h.getDate())
}

export function primeiroDiaDoMes(data: DataISO): DataISO {
  const { a, m } = parseISO(data)
  return toISO(a, m, 1)
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const MESES_LONGOS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

/** "2027-01-01" → "jan/27" */
export function rotuloMesFatura(mesFatura: DataISO): string {
  const { a, m } = parseISO(mesFatura)
  return `${MESES[m - 1]}/${String(a % 100).padStart(2, '0')}`
}

/** "2027-01-01" → "janeiro de 2027" */
export function rotuloMesLongo(data: DataISO): string {
  const { a, m } = parseISO(data)
  return `${MESES_LONGOS[m - 1]} de ${a}`
}

/** "2027-01-10" → "10/01/2027" */
export function formatarData(data: DataISO): string {
  const { a, m, d } = parseISO(data)
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${a}`
}

/** "2027-01-10" → "10/01" */
export function formatarDiaMes(data: DataISO): string {
  const { m, d } = parseISO(data)
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Divisão de valores
// ---------------------------------------------------------------------------

/** Divide o valor em n parcelas de centavos; a sobra vai para a 1ª. 10000 em 3 → [3334, 3333, 3333]. */
export function dividirValor(totalCentavos: number, n: number): number[] {
  if (!Number.isInteger(totalCentavos) || totalCentavos <= 0) throw new Error('Valor deve ser inteiro positivo em centavos')
  if (!Number.isInteger(n) || n < 1) throw new Error('Número de parcelas inválido')
  const base = Math.floor(totalCentavos / n)
  const sobra = totalCentavos - base * n
  return Array.from({ length: n }, (_, i) => (i === 0 ? base + sobra : base))
}

// ---------------------------------------------------------------------------
// Faturas — ÚNICO ponto com a regra de fechamento/vencimento (§5.2)
// ---------------------------------------------------------------------------

/**
 * Dado o mês de fatura (mês do vencimento), devolve as datas de fechamento e vencimento.
 * Se o dia de vencimento for maior que o de fechamento, ambos ficam no mesmo mês;
 * caso contrário, o fechamento é no mês anterior ao vencimento.
 */
export function datasDaFatura(mesFatura: DataISO, cartao: CartaoConfig): InfoFatura {
  const { a, m } = parseISO(mesFatura)
  const vencimento = dataNoMes(a, m, cartao.dia_vencimento)
  const mesmoMes = cartao.dia_vencimento > cartao.dia_fechamento
  const f = mesmoMes ? { a, m } : somarMeses(a, m, -1)
  const fechamento = dataNoMes(f.a, f.m, cartao.dia_fechamento)
  return { mesFatura: toISO(a, m, 1), fechamento, vencimento }
}

/** Converte o mês em que a fatura fecha no mês da fatura (mês do vencimento). */
function mesFaturaPeloFechamento(aFech: number, mFech: number, cartao: CartaoConfig): DataISO {
  const mesmoMes = cartao.dia_vencimento > cartao.dia_fechamento
  const v = mesmoMes ? { a: aFech, m: mFech } : somarMeses(aFech, mFech, 1)
  return toISO(v.a, v.m, 1)
}

/**
 * Calcula a fatura da compra.
 * - Se o dia da compra for menor que o fechamento do mês, entra na fatura que fecha naquele mês;
 * - se for maior ou igual, entra na que fecha no mês seguinte.
 * O fechamento considera o último dia do mês quando o dia não existe (ex.: 31 em fevereiro).
 */
export function calcularFatura(dataCompra: DataISO, cartao: CartaoConfig): InfoFatura {
  const { a, m } = parseISO(dataCompra)
  const fechamentoNoMes = dataNoMes(a, m, cartao.dia_fechamento)
  const fecha = dataCompra < fechamentoNoMes ? { a, m } : somarMeses(a, m, 1)
  return datasDaFatura(mesFaturaPeloFechamento(fecha.a, fecha.m, cartao), cartao)
}

// ---------------------------------------------------------------------------
// Margem de fechamento (§5.3)
// ---------------------------------------------------------------------------

export interface AnaliseFatura {
  calculada: InfoFatura
  /** True quando a compra está a até N dias (antes ou depois) de um fechamento. */
  naMargem: boolean
  /** Fechamento mais próximo da data da compra. */
  fechamentoProximo: DataISO
  /** Distância em dias até o fechamento mais próximo (negativo = compra antes do fechamento). */
  distanciaDias: number
  /** Opção alternativa: mês seguinte (compra antes do fechamento) ou anterior (no dia ou depois). */
  alternativa: InfoFatura
  sentidoAlternativa: 'seguinte' | 'anterior'
}

export function analisarFatura(dataCompra: DataISO, cartao: CartaoConfig): AnaliseFatura {
  const margem = cartao.margem_alerta_dias ?? 3
  const { a, m } = parseISO(dataCompra)
  let melhor: { data: DataISO; dist: number } | null = null
  for (const delta of [-1, 0, 1]) {
    const x = somarMeses(a, m, delta)
    const fech = dataNoMes(x.a, x.m, cartao.dia_fechamento)
    const dist = diferencaDias(fech, dataCompra) // compra − fechamento
    if (!melhor || Math.abs(dist) < Math.abs(melhor.dist)) melhor = { data: fech, dist }
  }
  const calculada = calcularFatura(dataCompra, cartao)
  const antes = melhor!.dist < 0
  const alternativa = datasDaFatura(somarMesesFatura(calculada.mesFatura, antes ? 1 : -1), cartao)
  return {
    calculada,
    naMargem: Math.abs(melhor!.dist) <= margem,
    fechamentoProximo: melhor!.data,
    distanciaDias: melhor!.dist,
    alternativa,
    sentidoAlternativa: antes ? 'seguinte' : 'anterior',
  }
}

export function estaNaMargem(dataCompra: DataISO, cartao: CartaoConfig): boolean {
  return analisarFatura(dataCompra, cartao).naMargem
}

// ---------------------------------------------------------------------------
// Geração de parcelas (§5.1)
// ---------------------------------------------------------------------------

export interface EntradaParcelas {
  valorCentavos: number
  qtdParcelas: number
  data: DataISO
  /** Forma do tipo "credito" (parcelável, com fatura). */
  credito: boolean
  /** Obrigatório no crédito: mês da fatura da 1ª parcela (1º dia do mês). */
  primeiraFatura?: DataISO | null
  /** Obrigatório no crédito. */
  cartao?: CartaoConfig | null
}

export function gerarParcelas(e: EntradaParcelas): ParcelaCalculada[] {
  const credito = e.credito
  const n = credito ? e.qtdParcelas : 1
  if (!credito && e.qtdParcelas !== 1) throw new Error('Somente compras no crédito podem ser parceladas')
  const valores = dividirValor(e.valorCentavos, n)
  if (!credito) {
    return [{ numero: 1, valor_centavos: valores[0], data_competencia: e.data, data_desembolso: e.data, mes_fatura: null }]
  }
  if (!e.cartao) throw new Error('Cartão não informado')
  if (!e.primeiraFatura) throw new Error('Fatura da 1ª parcela não informada')
  const cartao = e.cartao
  const primeira = primeiroDiaDoMes(e.primeiraFatura)
  return valores.map((v, i) => {
    const mes = somarMesesFatura(primeira, i)
    return {
      numero: i + 1,
      valor_centavos: v,
      data_competencia: e.data,
      data_desembolso: datasDaFatura(mes, cartao).vencimento,
      mes_fatura: mes,
    }
  })
}
