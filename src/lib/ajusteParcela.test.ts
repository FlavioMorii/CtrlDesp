import { describe, expect, it } from 'vitest'
import { ajustarParcelas, type ParcelaAjuste } from './ajusteParcela'

const p = (numero: number, valor: number, rateios: [string, number][]): ParcelaAjuste => ({
  numero, valor_centavos: valor, data_competencia: '2026-11-20', data_desembolso: '2026-12-05', mes_fatura: '2026-12-01',
  rateios: rateios.map(([responsavel_id, valor_centavos]) => ({ responsavel_id, valor_centavos })),
})
const porResp = (rs: { responsavel_id: string; valor_centavos: number }[]) => Object.fromEntries(rs.map((r) => [r.responsavel_id, r.valor_centavos]))

describe('ajustarParcelas', () => {
  it('parcela do meio: a diferença sai da última e o total não muda', () => {
    const parcelas = [p(1, 3000, [['A', 3000]]), p(2, 3000, [['A', 3000]]), p(3, 3000, [['A', 3000]])]
    const r = ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 9000 }], 1, 3500)
    expect(r.parcelas.map((x) => x.valor_centavos)).toEqual([3500, 3000, 2500])
    expect(r.valorTotal).toBe(9000)
    expect(porResp(r.rateios)).toEqual({ A: 9000 })
    expect(r.parcelas[2].rateios).toEqual([{ responsavel_id: 'A', valor_centavos: 2500 }])
  })

  it('a última parcela: o total da compra muda pela diferença', () => {
    const parcelas = [p(1, 3000, [['A', 3000]]), p(2, 3000, [['A', 3000]]), p(3, 3000, [['A', 3000]])]
    const r = ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 9000 }], 3, 3500)
    expect(r.parcelas.map((x) => x.valor_centavos)).toEqual([3000, 3000, 3500])
    expect(r.valorTotal).toBe(9500)
    expect(porResp(r.rateios)).toEqual({ A: 9500 })
  })

  it('com duas pessoas, quem tem a maior parte da parcela leva a diferença; a soma por pessoa não muda', () => {
    const parcelas = [p(1, 3000, [['A', 2000], ['B', 1000]]), p(2, 3000, [['A', 2000], ['B', 1000]])]
    const r = ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 4000 }, { responsavel_id: 'B', valor_centavos: 2000 }], 1, 3500)
    expect(porResp(r.parcelas[0].rateios)).toEqual({ A: 2500, B: 1000 })
    expect(porResp(r.parcelas[1].rateios)).toEqual({ A: 1500, B: 1000 })
    expect(porResp(r.rateios)).toEqual({ A: 4000, B: 2000 })
  })

  it('valor igual não altera nada', () => {
    const parcelas = [p(1, 3000, [['A', 3000]]), p(2, 3000, [['A', 3000]])]
    const r = ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 6000 }], 1, 3000)
    expect(r.parcelas.map((x) => x.valor_centavos)).toEqual([3000, 3000])
  })

  it('recusa quando a última parcela não tem valor para receber a diferença', () => {
    const parcelas = [p(1, 3000, [['A', 3000]]), p(2, 100, [['A', 100]])]
    expect(() => ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 3100 }], 1, 3200)).toThrow('última parcela')
  })

  it('recusa valor zero ou parcela inexistente', () => {
    const parcelas = [p(1, 3000, [['A', 3000]])]
    expect(() => ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 3000 }], 1, 0)).toThrow()
    expect(() => ajustarParcelas(parcelas, [{ responsavel_id: 'A', valor_centavos: 3000 }], 5, 100)).toThrow('não encontrada')
  })
})
