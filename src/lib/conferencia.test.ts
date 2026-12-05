import { describe, expect, it } from 'vitest'
import { conferir } from './conferencia'

describe('conferir', () => {
  it('confere quando o saldo informado é o esperado', () => {
    // Antes: 50,00. Pedágios lançados: 19,30 e 6,20. Esperado: 24,50. Informado: 24,50.
    const r = conferir({ saldoAnteriorCentavos: 5000, consumoCentavos: 2550, saldoInformadoCentavos: 2450 })
    expect(r.saldoEsperadoCentavos).toBe(2450)
    expect(r.diferencaCentavos).toBe(0)
    expect(r.situacao).toBe('confere')
  })
  it('entrou mais: recarga não lançada (saldo subiu além do esperado)', () => {
    // Esperado 24,50; extrato 74,50 → entrou 50,00 que não está lançado como consumo.
    const r = conferir({ saldoAnteriorCentavos: 5000, consumoCentavos: 2550, saldoInformadoCentavos: 7450 })
    expect(r.diferencaCentavos).toBe(5000)
    expect(r.situacao).toBe('entrou')
  })
  it('saiu mais: pedágio que não foi lançado', () => {
    // Esperado 24,50; extrato 14,50 → saiu 10,00 a mais que o lançado.
    const r = conferir({ saldoAnteriorCentavos: 5000, consumoCentavos: 2550, saldoInformadoCentavos: 1450 })
    expect(r.diferencaCentavos).toBe(-1000)
    expect(r.situacao).toBe('saiu')
  })
})

describe('conferir com recargas da conta', () => {
  it('recarga lançada para esta conta entra no saldo esperado', () => {
    // Antes: 50,00. Recarga de 50,00 lançada para a tag. Pedágios: 25,50. Esperado: 74,50.
    const r = conferir({ saldoAnteriorCentavos: 5000, entradasCentavos: 5000, consumoCentavos: 2550, saldoInformadoCentavos: 7450 })
    expect(r.saldoEsperadoCentavos).toBe(7450)
    expect(r.situacao).toBe('confere')
  })
  it('recarga não lançada continua aparecendo como entrou', () => {
    const r = conferir({ saldoAnteriorCentavos: 5000, entradasCentavos: 0, consumoCentavos: 2550, saldoInformadoCentavos: 7450 })
    expect(r.diferencaCentavos).toBe(5000)
    expect(r.situacao).toBe('entrou')
  })
})
