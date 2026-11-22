import { describe, expect, it } from 'vitest'
import { dividirValor } from './parcelas'
import { calcularRateio, ratearParcelas, type Rateio } from './rateio'

const EU = 'eu'
const JOAO = 'joao'
const MARIA = 'maria'

function somaPorResponsavel(matriz: Rateio[][]): Record<string, number> {
  const s: Record<string, number> = {}
  for (const linha of matriz) for (const r of linha) s[r.responsavel_id] = (s[r.responsavel_id] ?? 0) + r.valor_centavos
  return s
}

function conferir(parcelas: number[], rateios: Rateio[], matriz: Rateio[][]) {
  matriz.forEach((linha, i) => expect(linha.reduce((a, r) => a + r.valor_centavos, 0)).toBe(parcelas[i]))
  const s = somaPorResponsavel(matriz)
  for (const r of rateios) expect(s[r.responsavel_id]).toBe(r.valor_centavos)
}

describe('calcularRateio', () => {
  it('sem divisão fica 100% com o padrão', () => {
    expect(calcularRateio(5000, EU, [])).toEqual({ ok: true, rateios: [{ responsavel_id: EU, valor_centavos: 5000 }] })
  })

  it('por valor: restante fica com o padrão, que vai por último', () => {
    const r = calcularRateio(30000, EU, [{ responsavelId: JOAO, modo: 'valor', quantia: 10000 }])
    expect(r).toEqual({ ok: true, rateios: [
      { responsavel_id: JOAO, valor_centavos: 10000 },
      { responsavel_id: EU, valor_centavos: 20000 },
    ] })
  })

  it('por percentual', () => {
    const r = calcularRateio(10000, EU, [{ responsavelId: JOAO, modo: 'percentual', quantia: 50 }])
    expect(r).toEqual({ ok: true, rateios: [
      { responsavel_id: JOAO, valor_centavos: 5000 },
      { responsavel_id: EU, valor_centavos: 5000 },
    ] })
  })

  it('100% para terceiro omite o padrão', () => {
    const r = calcularRateio(10000, EU, [{ responsavelId: JOAO, modo: 'percentual', quantia: 100 }])
    expect(r).toEqual({ ok: true, rateios: [{ responsavel_id: JOAO, valor_centavos: 10000 }] })
  })

  it('valida soma maior que o total, duplicidade e padrão na divisão', () => {
    expect(calcularRateio(1000, EU, [{ responsavelId: JOAO, modo: 'valor', quantia: 1001 }]).ok).toBe(false)
    expect(calcularRateio(1000, EU, [
      { responsavelId: JOAO, modo: 'valor', quantia: 100 },
      { responsavelId: JOAO, modo: 'valor', quantia: 100 },
    ]).ok).toBe(false)
    expect(calcularRateio(1000, EU, [{ responsavelId: EU, modo: 'valor', quantia: 100 }]).ok).toBe(false)
    expect(calcularRateio(1000, EU, [{ responsavelId: JOAO, modo: 'percentual', quantia: 0 }]).ok).toBe(false)
  })
})

describe('ratearParcelas', () => {
  it('300,00 em 3x com 100,00 do terceiro: somas exatas e sobra na 1ª', () => {
    const parcelas = dividirValor(30000, 3)
    const r = calcularRateio(30000, EU, [{ responsavelId: JOAO, modo: 'valor', quantia: 10000 }])
    if (!r.ok) throw new Error(r.erro)
    const m = ratearParcelas(parcelas, r.rateios)
    conferir(parcelas, r.rateios, m)
    expect(m[0]).toEqual([{ responsavel_id: JOAO, valor_centavos: 3334 }, { responsavel_id: EU, valor_centavos: 6666 }])
    expect(m[1]).toEqual([{ responsavel_id: JOAO, valor_centavos: 3333 }, { responsavel_id: EU, valor_centavos: 6667 }])
    expect(m[2]).toEqual([{ responsavel_id: JOAO, valor_centavos: 3333 }, { responsavel_id: EU, valor_centavos: 6667 }])
  })

  it('100,00 em 3x com 50%: somas exatas', () => {
    const parcelas = dividirValor(10000, 3)
    const r = calcularRateio(10000, EU, [{ responsavelId: JOAO, modo: 'percentual', quantia: 50 }])
    if (!r.ok) throw new Error(r.erro)
    const m = ratearParcelas(parcelas, r.rateios)
    conferir(parcelas, r.rateios, m)
    expect(somaPorResponsavel(m)).toEqual({ [JOAO]: 5000, [EU]: 5000 })
  })

  it('casos variados: somas sempre exatas e sem negativos', () => {
    const casos: [number, number, Rateio[]][] = [
      [1, 1, [{ responsavel_id: EU, valor_centavos: 1 }]],
      [7, 3, [{ responsavel_id: JOAO, valor_centavos: 1 }, { responsavel_id: MARIA, valor_centavos: 1 }, { responsavel_id: EU, valor_centavos: 5 }]],
      [100001, 12, [{ responsavel_id: JOAO, valor_centavos: 33333 }, { responsavel_id: MARIA, valor_centavos: 1 }, { responsavel_id: EU, valor_centavos: 66667 }]],
      [999999, 10, [{ responsavel_id: JOAO, valor_centavos: 999998 }, { responsavel_id: EU, valor_centavos: 1 }]],
      [5, 5, [{ responsavel_id: JOAO, valor_centavos: 3 }, { responsavel_id: EU, valor_centavos: 2 }]],
    ]
    for (const [total, n, rateios] of casos) {
      const parcelas = dividirValor(total, n)
      const m = ratearParcelas(parcelas, rateios)
      conferir(parcelas, rateios, m)
      for (const linha of m) for (const x of linha) expect(x.valor_centavos).toBeGreaterThan(0)
    }
  })

  it('rejeita rateios que não somam o total', () => {
    expect(() => ratearParcelas([100], [{ responsavel_id: EU, valor_centavos: 99 }])).toThrow()
  })
})
