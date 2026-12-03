import { describe, expect, it } from 'vitest'
import { centavosParaInput, completarCentavos, formatarBRL, mascararValor, parseBRL, parsePercentual } from './dinheiro'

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

describe('mascararValor', () => {
  it('digitos entram pela direita com 2 casas', () => {
    expect(mascararValor('1', '')).toBe('0,01')
    expect(mascararValor('0,012', '0,01')).toBe('0,12')
    expect(mascararValor('0,123', '0,12')).toBe('1,23')
    expect(mascararValor('1,234', '1,23')).toBe('12,34')
    expect(mascararValor('1.234,567', '1.234,56')).toBe('12.345,67')
  })
  it('apagar tira o ultimo digito', () => {
    expect(mascararValor('12,3', '12,34')).toBe('1,23')
    expect(mascararValor('0,0', '0,01')).toBe('')
    expect(mascararValor('', '0,01')).toBe('')
  })
  it('texto colado e lido como valor', () => {
    expect(mascararValor('12,5', '')).toBe('12,50')
    expect(mascararValor('R$ 1.234,56', '')).toBe('1.234,56')
    expect(mascararValor('150', '')).toBe('150,00')
  })
  it('ignora letras e zero', () => {
    expect(mascararValor('a', '')).toBe('')
    expect(mascararValor('0', '')).toBe('')
  })
  it('negativo so quando permitido', () => {
    expect(mascararValor('-', '', true)).toBe('-')
    expect(mascararValor('-5', '-', true)).toBe('-0,05')
    expect(mascararValor('-5', '', false)).toBe('0,05')
  })
  it('resultado e lido de volta por parseBRL', () => {
    expect(parseBRL(mascararValor('1.234,567', '1.234,56'))).toBe(1234567)
  })
})
