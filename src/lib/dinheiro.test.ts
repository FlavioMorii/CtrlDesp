import { describe, expect, it } from 'vitest'
import { centavosParaInput, completarCentavos, formatarBRL, parseBRL, parsePercentual } from './dinheiro'

describe('formatarBRL', () => {
  it('formata com milhar e centavos', () => {
    expect(formatarBRL(0)).toBe('R$ 0,00')
    expect(formatarBRL(5)).toBe('R$ 0,05')
    expect(formatarBRL(123456)).toBe('R$ 1.234,56')
    expect(formatarBRL(100000000)).toBe('R$ 1.000.000,00')
    expect(formatarBRL(-150)).toBe('-R$ 1,50')
    expect(formatarBRL(245000, false)).toBe('2.450,00')
  })
})

describe('parseBRL', () => {
  it.each([
    ['12', 1200],
    ['12,5', 1250],
    ['12,50', 1250],
    ['0,01', 1],
    ['1.234,56', 123456],
    ['1234.56', 123456],
    ['1.234', 123400],
    ['R$ 10,00', 1000],
    [' 7 ', 700],
  ])('%s → %i', (t, c) => expect(parseBRL(t)).toBe(c))

  it.each(['', 'abc', '1,234', '12,345', '1,2,3'])('rejeita %s', (t) => expect(parseBRL(t)).toBeNull())

  it('ida e volta com centavosParaInput', () => {
    expect(parseBRL(centavosParaInput(123456))).toBe(123456)
  })
})

describe('parsePercentual', () => {
  it('aceita vírgula e rejeita fora da faixa', () => {
    expect(parsePercentual('50')).toBe(50)
    expect(parsePercentual('33,5%')).toBe(33.5)
    expect(parsePercentual('101')).toBeNull()
    expect(parsePercentual('x')).toBeNull()
  })
})

describe('completarCentavos', () => {
  it('completa valores inteiros com ,00', () => {
    expect(completarCentavos('250')).toBe('250,00')
    expect(completarCentavos('1.234')).toBe('1234,00')
    expect(completarCentavos('R$ 10')).toBe('10,00')
  })
  it('mantém valores com centavos ou inválidos', () => {
    expect(completarCentavos('12,5')).toBe('12,5')
    expect(completarCentavos('12,50')).toBe('12,50')
    expect(completarCentavos('12.50')).toBe('12.50')
    expect(completarCentavos('abc')).toBe('abc')
    expect(completarCentavos('')).toBe('')
  })
})
