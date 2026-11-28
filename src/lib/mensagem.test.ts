import { describe, expect, it } from 'vitest'
import { analisarMensagem, sugerirLancamento } from './mensagem'

const HOJE = '2026-11-28'
const cad = {
  formas: [{ id: 'f-cred', nome: 'Crédito', tipo: 'credito' }, { id: 'f-pix', nome: 'Pix', tipo: 'avista' }],
  contas: [{ id: 'c-master', nome: 'Master', forma_pagamento_id: 'f-cred', ultimos_digitos: '1234' }],
}

describe('analisarMensagem', () => {
  it('compra no cartão: valor, data, loja e últimos dígitos', () => {
    const a = analisarMensagem('Compra aprovada no cartão final 1234 em MERCADO XYZ R$ 150,30 em 12/11 às 18:42', HOJE)
    expect(a.valorCentavos).toBe(15030)
    expect(a.data).toBe('2026-11-12')
    expect(a.loja).toBe('MERCADO XYZ')
    expect(a.ultimosDigitos).toBe('1234')
    expect(a.forma).toBe('credito')
    expect(a.ehSaldo).toBe(false)
  })
  it('valor com milhar e data com ano', () => {
    const a = analisarMensagem('Compra de R$ 1.234,56 em LOJA ABC 10/03/2026', HOJE)
    expect(a.valorCentavos).toBe(123456)
    expect(a.data).toBe('2026-03-10')
    expect(a.loja).toBe('LOJA ABC')
  })
  it('"hoje" e "ontem" sem data explícita', () => {
    expect(analisarMensagem('Pix de R$ 80,00 hoje', HOJE).data).toBe(HOJE)
    expect(analisarMensagem('Pix de R$ 80,00 ontem', HOJE).data).toBe('2026-11-27')
  })
  it('reconhece a forma citada e o cartão com asteriscos', () => {
    const a = analisarMensagem('Pix enviado R$ 20,00 · cartão ****5678', HOJE)
    expect(a.forma).toBe('pix')
    expect(analisarMensagem('Compra no crédito xxxx9999 R$ 5,00', HOJE).ultimosDigitos).toBe('9999')
  })
  it('mensagem de saldo não é compra', () => {
    const a = analisarMensagem('Seu saldo disponível é R$ 1.234,56', HOJE)
    expect(a.ehSaldo).toBe(true)
  })
})

describe('sugerirLancamento', () => {
  it('casa o cartão pelos últimos dígitos e preenche a forma e o valor', () => {
    const r = sugerirLancamento('Compra aprovada no cartão final 1234 em MERCADO XYZ R$ 150,30 em 12/11', HOJE, cad)
    if ('erro' in r) throw new Error(r.erro)
    expect(r.valorTexto).toBe('150,30')
    expect(r.contaId).toBe('c-master')
    expect(r.formaId).toBe('f-cred')
    expect(r.avisos).toEqual([])
  })
  it('cartão desconhecido vira aviso, não erro', () => {
    const r = sugerirLancamento('Compra final 4321 em PADARIA R$ 9,90', HOJE, cad)
    if ('erro' in r) throw new Error(r.erro)
    expect(r.contaId).toBeNull()
    expect(r.avisos.join(' ')).toContain('4321')
  })
  it('mensagem sem valor ou de saldo é recusada', () => {
    expect('erro' in sugerirLancamento('Olá, tudo bem?', HOJE, cad)).toBe(true)
    expect('erro' in sugerirLancamento('Seu saldo é R$ 10,00', HOJE, cad)).toBe(true)
  })
})

describe('exemplos reais de SMS do banco', () => {
  const sms = [
    { t: 'Olá! Identificamos uma compra aprovada no seu cartão Itau final 3677.\n\nVi aqui que foi no valor de R$ 5,99, em ITAUSHOP, dia 24/11, às 10:12.', loja: 'ITAUSHOP', digitos: '3677', valor: '5,99', data: '2026-11-24', parcelas: 1 },
    { t: 'Olá! Identificamos uma compra aprovada no seu cartão Itau final 1105.\n\nVi aqui que foi no valor de R$ 89,78, em IFD*EMPREENDIMENTOS PA, dia 24/11, às 13:23.', loja: 'IFD*EMPREENDIMENTOS PA', digitos: '1105', valor: '89,78', data: '2026-11-24', parcelas: 1 },
    { t: 'Olá! Identificamos uma compra aprovada no seu cartão adicional Itau final 1955.\n\nVi aqui que foi no valor de R$ 6,95, em ESTAPAR*ZAD*SAO*PAUL, dia 25/11, às 14:05.', loja: 'ESTAPAR*ZAD*SAO*PAUL', digitos: '1955', valor: '6,95', data: '2026-11-25', parcelas: 1 },
    { t: 'Olá! Identificamos uma compra parcelada, em 6 vezes, aprovada no seu cartão adicional Itau final 1955.\n\nVi aqui que foi no valor de R$ 667,60, em AREZZO OUTLET, dia 27/11, às 10:56.', loja: 'AREZZO OUTLET', digitos: '1955', valor: '667,60', data: '2026-11-27', parcelas: 6 },
    { t: 'Olá! Identificamos uma compra parcelada, em 3 vezes, aprovada no seu cartão adicional Itau final 1955.\n\nVi aqui que foi no valor de R$ 342,72, em DROGARIA SA, dia 27/11, às 15:21.', loja: 'DROGARIA SA', digitos: '1955', valor: '342,72', data: '2026-11-27', parcelas: 3 },
  ]
  for (const e of sms) {
    it(`lê: ${e.loja} (${e.valor}, ${e.parcelas}x)`, () => {
      const a = analisarMensagem(e.t, HOJE)
      expect(a.loja).toBe(e.loja)
      expect(a.ultimosDigitos).toBe(e.digitos)
      expect(a.valorCentavos).toBe(Math.round(Number(e.valor.replace('.', '').replace(',', '.')) * 100))
      expect(a.data).toBe(e.data)
      expect(a.parcelas ?? 1).toBe(e.parcelas)
      expect(a.forma).toBe('credito')
    })
  }
})
