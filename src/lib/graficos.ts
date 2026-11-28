// Dados para os gráficos: parcelas de um período (paginadas) e totais por grupo.
import { mesVizinho } from './consultas'
import { hojeISO, primeiroDiaDoMes, ultimoDiaDoMes, parseISO, toISO, type DataISO } from './parcelas'
import { supabase } from './supabase'
import type { Responsavel } from './tipos'

/** Parcela com o que o gráfico precisa: o grupo da despesa e os rateios. */
export interface ParcelaGrafico {
  id: string
  valor_centavos: number
  data_competencia: DataISO
  despesa: { id: string; grupo_id: string }
  parcela_rateios: { responsavel_id: string; valor_centavos: number }[]
}

const PAGINA = 1000

/** Todas as parcelas com data de competência no intervalo, lendo o banco em páginas. */
export async function buscarParcelasPeriodo(ini: DataISO, fim: DataISO): Promise<ParcelaGrafico[]> {
  const todas: ParcelaGrafico[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await supabase
      .from('parcelas')
      .select('id, valor_centavos, data_competencia, despesa:despesas!inner(id, grupo_id), parcela_rateios(responsavel_id, valor_centavos)')
      .gte('data_competencia', ini)
      .lte('data_competencia', fim)
      .order('data_competencia')
      .order('id')
      .range(de, de + PAGINA - 1)
    if (error) throw error
    const pagina = (data ?? []) as unknown as ParcelaGrafico[]
    todas.push(...pagina)
    if (pagina.length < PAGINA) break
  }
  return todas
}

/** "meus" = só a parte dos responsáveis da família; "cheio" = valor total da parcela. */
export type VisaoValor = 'meus' | 'cheio'

export function valorDaParcela(p: ParcelaGrafico, visao: VisaoValor, tipos: Map<string, Responsavel['tipo']>): number {
  if (visao === 'cheio') return Number(p.valor_centavos)
  return p.parcela_rateios
    .filter((r) => tipos.get(r.responsavel_id) === 'familia')
    .reduce((s, r) => s + Number(r.valor_centavos), 0)
}

/** Total por grupo (centavos), do maior para o menor, sem grupos zerados. */
export function totaisPorGrupo(parcelas: ParcelaGrafico[], visao: VisaoValor, tipos: Map<string, Responsavel['tipo']>): { grupoId: string; centavos: number }[] {
  const m = new Map<string, number>()
  for (const p of parcelas) {
    const v = valorDaParcela(p, visao, tipos)
    if (v === 0) continue
    m.set(p.despesa.grupo_id, (m.get(p.despesa.grupo_id) ?? 0) + v)
  }
  return [...m].map(([grupoId, centavos]) => ({ grupoId, centavos })).sort((a, b) => b.centavos - a.centavos)
}

export interface PeriodoDef {
  ini: DataISO
  fim: DataISO
}

export type Predefinido = 'mes_atual' | 'mes_anterior' | 'ultimos_12' | 'ano_atual' | 'ano_anterior'

export const PREDEFINIDOS: { valor: Predefinido; rotulo: string }[] = [
  { valor: 'mes_atual', rotulo: 'Mês atual' },
  { valor: 'mes_anterior', rotulo: 'Mês anterior' },
  { valor: 'ultimos_12', rotulo: 'Últimos 12 meses' },
  { valor: 'ano_atual', rotulo: 'Ano atual' },
  { valor: 'ano_anterior', rotulo: 'Ano anterior' },
]

/** Intervalo de um predefinido, tomando "hoje" como referência. */
export function periodoPredefinido(p: Predefinido, hoje: DataISO = hojeISO()): PeriodoDef {
  const { a, m } = parseISO(hoje)
  const fimDoMes = (mes: DataISO) => ultimoDiaDoMes(parseISO(mes).a, parseISO(mes).m)
  switch (p) {
    case 'mes_atual': {
      const ini = primeiroDiaDoMes(hoje)
      return { ini, fim: toISO(a, m, fimDoMes(ini)) }
    }
    case 'mes_anterior': {
      const ini = primeiroDiaDoMes(mesVizinho(hoje, -1))
      return { ini, fim: toISO(parseISO(ini).a, parseISO(ini).m, fimDoMes(ini)) }
    }
    case 'ultimos_12': {
      const ini = primeiroDiaDoMes(mesVizinho(hoje, -11))
      return { ini, fim: toISO(a, m, fimDoMes(hoje)) }
    }
    case 'ano_atual':
      return { ini: toISO(a, 1, 1), fim: toISO(a, 12, 31) }
    case 'ano_anterior':
      return { ini: toISO(a - 1, 1, 1), fim: toISO(a - 1, 12, 31) }
  }
}
