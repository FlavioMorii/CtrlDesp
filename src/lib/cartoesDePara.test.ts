import { describe, expect, it } from 'vitest'
import { contaDoFinal, finaisDaConta, lerFinaisExtras } from './cartoes'
import { chaveLoja, deveAprender, lojaDoDePara } from './deParaLojas'
import { sugerirLancamento } from './mensagem'
import { ordenarPor } from './prefs'

describe('finais do cartão', () => {
  const contas = [
    { id: 'a', ultimos_digitos: '1111', finais_extras: ['2222'] },
    { id: 'b', ultimos_digitos: '2222', finais_extras: [] },
    { id: 'c', ultimos_digitos: null, finais_extras: ['3333'] },
  ]
  it('principal tem preferência sobre o extra', () => {
    expect(contaDoFinal(contas, '2222')?.id).toBe('b')
    expect(contaDoFinal(contas, '1111')?.id).toBe('a')
    expect(contaDoFinal(contas, '3333')?.id).toBe('c')
    expect(contaDoFinal(contas, '9999')).toBeUndefined()
    expect(contaDoFinal(contas, null)).toBeUndefined()
  })
  it('lista os finais com o principal primeiro', () => {
    expect(finaisDaConta(contas[0])).toEqual(['1111', '2222'])
    expect(finaisDaConta(contas[2])).toEqual(['3333'])
  })
  it('lê os finais digitados', () => {
    expect(lerFinaisExtras('5678, 9012;5678')).toEqual(['5678', '9012'])
    expect(lerFinaisExtras('')).toEqual([])
    expect(lerFinaisExtras('123')).toBeNull()
  })
})

describe('de-para de lojas', () => {
  it('chave ignora maiúsculas, acentos e símbolos', () => {
    expect(chaveLoja('MERCADOLIVRE*3PROD')).toBe('mercadolivre3prod')
    expect(chaveLoja('Padaria São João')).toBe('padariasaojoao')
  })
  it('só aprende quando os nomes são diferentes', () => {
    expect(deveAprender('PAG*PADARIASJ', 'Padaria São João')).toBe(true)
    expect(deveAprender('Padaria São João', 'PADARIA SAO JOAO')).toBe(false)
    expect(deveAprender('', 'x')).toBe(false)
    expect(deveAprender('x', ' ')).toBe(false)
  })
  it('procura pela chave', () => {
    const dp = new Map([['pagpadariasj', 'Padaria São João']])
    expect(lojaDoDePara(dp, 'PAG*PADARIASJ')).toBe('Padaria São João')
    expect(lojaDoDePara(dp, 'outra')).toBeNull()
    expect(lojaDoDePara(undefined, 'PAG*PADARIASJ')).toBeNull()
  })
  it('mensagem do banco usa o de-para e o final extra', () => {
    const cad = {
      formas: [{ id: 'f-cred', nome: 'Crédito', tipo: 'credito' }],
      contas: [{ id: 'c-master', nome: 'Master', forma_pagamento_id: 'f-cred', ultimos_digitos: '1234', finais_extras: ['4321'] }],
    }
    const r = sugerirLancamento('Compra aprovada no cartão final 4321 em MERCADO XYZ R$ 150,30 em 12/11', '2026-11-28', cad, new Map([['mercadoxyz', 'Mercado do Bairro']]))
    if ('erro' in r) throw new Error(r.erro)
    expect(r.contaId).toBe('c-master')
    expect(r.loja).toBe('Mercado do Bairro')
    expect(r.lojaOrigem).toBe('MERCADO XYZ')
  })
})

describe('ordem dos cadastros', () => {
  const itens = ['/formas', '/grupos', '/conferencia', '/conferencia-fatura']
  it('aplica a ordem salva e deixa os novos no fim', () => {
    expect(ordenarPor(itens, ['/conferencia-fatura', '/conferencia'], (x) => x)).toEqual(['/conferencia-fatura', '/conferencia', '/formas', '/grupos'])
    expect(ordenarPor(itens, [], (x) => x)).toEqual(itens)
  })
})
