import { describe, expect, it } from 'vitest'
import { lerFaturaCsv } from './faturaCsv'
import { compararFatura, type LancamentoApp } from './conferenciaFatura'

const CSV = [
  ';Fatura Aberta - Janeiro/2027;;;;;;;;',
  ';Data;Lançamento;Parcelamento;Valor;;Titularidade;Nome;Tipo do cartão;Número do cartão',
  ';31/03/2026;Loja A;Parcela 9 de 10;R$ 100,00;;Adicional;Fulana;Físico;****2222',
  ';25/11/2026;Padaria B;;R$ 40,00;;Titular;Fulano;Físico;****1111',
  ';26/11/2026;Posto C;;R$ 10,00;;Titular;Fulano;Virtual recorrente;****3333',
  ';27/11/2026;Loja D;Parcela 2 de 3;R$ 25,00;;Titular;Fulano;Físico;****1111',
].join('\n')

const app = (p: Partial<LancamentoApp> & Pick<LancamentoApp, 'id' | 'final' | 'valorCentavos'>): LancamentoApp => ({
  numero: 1,
  total: 1,
  data: '2026-11-01',
  loja: null,
  ...p,
})

describe('compararFatura', () => {
  it('confere por cartão, valor e parcela; aponta o que falta dos dois lados', () => {
    const fatura = lerFaturaCsv(CSV)
    const lancApp: LancamentoApp[] = [
      app({ id: 'a', final: '2222', valorCentavos: 10000, numero: 9, total: 10, data: '2026-03-31' }),
      app({ id: 'b', final: '1111', valorCentavos: 4000 }),
      app({ id: 'x', final: '1111', valorCentavos: 9999 }), // não está no extrato
    ]
    const r = compararFatura(fatura, lancApp, new Set(['2222', '1111']))
    expect(r.conferidos).toBe(2)
    expect(r.naoLancados.map((l) => l.descricao)).toEqual(['Posto C', 'Loja D'])
    expect(r.naoNoExtrato.map((a) => a.id)).toEqual(['x'])
    expect(r.finaisSemCadastro).toEqual(['3333'])
  })

  it('a mesma parcela de um cartão não confere com o valor de outro', () => {
    const fatura = lerFaturaCsv(CSV)
    const r = compararFatura(fatura, [app({ id: 'a', final: '9999', valorCentavos: 4000 })], new Set())
    expect(r.conferidos).toBe(0)
    expect(r.naoNoExtrato).toHaveLength(1)
  })

  it('soma do extrato e do app', () => {
    const fatura = lerFaturaCsv(CSV)
    const r = compararFatura(fatura, [app({ id: 'b', final: '1111', valorCentavos: 4000 })], new Set(['1111']))
    expect(r.somaExtratoCentavos).toBe(10000 + 4000 + 1000 + 2500)
    expect(r.somaAppCentavos).toBe(4000)
  })
})
