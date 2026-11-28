import { describe, expect, it } from 'vitest'
import { periodoPredefinido, totaisPorGrupo, valorDaParcela, type ParcelaGrafico } from './graficos'

const tipos = new Map([['eu', 'familia' as const], ['joao', 'terceiro' as const]])
const parcela = (grupo: string, valor: number, rateios: [string, number][]): ParcelaGrafico => ({
  id: Math.random().toString(), valor_centavos: valor, data_competencia: '2026-05-10',
  despesa: { id: 'd', grupo_id: grupo }, parcela_rateios: rateios.map(([responsavel_id, valor_centavos]) => ({ responsavel_id, valor_centavos })),
})

describe('periodoPredefinido', () => {
  const hoje = '2026-05-17'
  it('mês atual e anterior', () => {
    expect(periodoPredefinido('mes_atual', hoje)).toEqual({ ini: '2026-05-01', fim: '2026-05-31' })
    expect(periodoPredefinido('mes_anterior', hoje)).toEqual({ ini: '2026-04-01', fim: '2026-04-30' })
  })
  it('últimos 12 meses incluem o mês atual', () => {
    expect(periodoPredefinido('ultimos_12', hoje)).toEqual({ ini: '2025-06-01', fim: '2026-05-31' })
  })
  it('ano atual e anterior', () => {
    expect(periodoPredefinido('ano_atual', hoje)).toEqual({ ini: '2026-01-01', fim: '2026-12-31' })
    expect(periodoPredefinido('ano_anterior', hoje)).toEqual({ ini: '2025-01-01', fim: '2025-12-31' })
  })
})

describe('totais por grupo', () => {
  it('"meus gastos" soma só a parte da família; "valor cheio" soma tudo', () => {
    const ps = [parcela('g1', 10000, [['eu', 6000], ['joao', 4000]]), parcela('g2', 3000, [['eu', 3000]])]
    expect(totaisPorGrupo(ps, 'meus', tipos)).toEqual([{ grupoId: 'g1', centavos: 6000 }, { grupoId: 'g2', centavos: 3000 }])
    expect(totaisPorGrupo(ps, 'cheio', tipos)).toEqual([{ grupoId: 'g1', centavos: 10000 }, { grupoId: 'g2', centavos: 3000 }])
  })
  it('ordena do maior para o menor e não traz grupos zerados', () => {
    const ps = [parcela('g1', 1000, [['joao', 1000]]), parcela('g2', 5000, [['eu', 5000]])]
    expect(totaisPorGrupo(ps, 'meus', tipos)).toEqual([{ grupoId: 'g2', centavos: 5000 }])
    expect(valorDaParcela(ps[0], 'meus', tipos)).toBe(0)
  })
})
