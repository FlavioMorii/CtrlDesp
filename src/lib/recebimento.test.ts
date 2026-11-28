import { describe, expect, it } from 'vitest'
import { valorEmAberto } from './consultas'

describe('valorEmAberto', () => {
  it('desconta o que já foi recebido em parte', () => {
    expect(valorEmAberto({ valor_centavos: 4000, recebido_centavos: 1500, recebido_em: null })).toBe(2500)
  })
  it('é zero quando já foi recebido por completo', () => {
    expect(valorEmAberto({ valor_centavos: 4000, recebido_centavos: 4000, recebido_em: '2026-05-02' })).toBe(0)
  })
  it('é o valor total quando nada foi recebido', () => {
    expect(valorEmAberto({ valor_centavos: 3000, recebido_centavos: 0, recebido_em: null })).toBe(3000)
  })
})
