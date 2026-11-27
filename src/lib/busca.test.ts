import { describe, expect, it } from 'vitest'
import { contemTermos, normalizarTexto } from './busca'

describe('normalizarTexto', () => {
  it('ignora maiúsculas, acentos e espaços extras', () => {
    expect(normalizarTexto('  Ração  Gato ')).toBe('racao gato')
  })
  it('aceita valor nulo', () => {
    expect(normalizarTexto(null)).toBe('')
  })
})

describe('contemTermos', () => {
  it('casa todos os termos, em qualquer ordem', () => {
    expect(contemTermos('Ração para o gato', 'gato racao')).toBe(true)
  })
  it('não casa se faltar algum termo', () => {
    expect(contemTermos('Ração para o gato', 'gato cachorro')).toBe(false)
  })
  it('não diferencia acento nem caixa', () => {
    expect(contemTermos('Almoço de domingo', 'ALMOCO')).toBe(true)
  })
  it('busca vazia casa tudo, inclusive descrição vazia', () => {
    expect(contemTermos(null, '   ')).toBe(true)
  })
  it('descrição vazia não casa termo nenhum', () => {
    expect(contemTermos(null, 'pizza')).toBe(false)
  })
})
