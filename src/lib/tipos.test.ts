import { describe, expect, it } from 'vitest'
import { normalizarSigla, rotulo } from './tipos'

describe('siglas', () => {
  it('normaliza: maiúscula, até 3, vazio vira null', () => {
    expect(normalizarSigla(' pix ')).toBe('PIX')
    expect(normalizarSigla('alim')).toBe('ALI')
    expect(normalizarSigla('   ')).toBeNull()
  })
  it('rótulo usa a sigla só quando existe e o modo está ligado', () => {
    expect(rotulo({ nome: 'Pix', sigla: 'PX' }, true)).toBe('PX')
    expect(rotulo({ nome: 'Pix', sigla: 'PX' }, false)).toBe('Pix')
    expect(rotulo({ nome: 'Pix', sigla: null }, true)).toBe('Pix')
  })
})
