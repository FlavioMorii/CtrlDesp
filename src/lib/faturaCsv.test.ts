import { describe, expect, it } from 'vitest'
import { decodificarArquivo, lerFaturaCsv } from './faturaCsv'

// CSV fictício, no mesmo formato do banco (separador ";", cabeçalho e lista de lançamentos).
const CSV = [
  ';;;;;;;;;',
  ';Nome;Fulano de Tal;;;;;;;',
  ';;;;;;;;;',
  ';Fatura Aberta - Janeiro/2027;;;;;;;;',
  ';Cartão;;;;;Valor (parcial);;Vencimento;',
  ';Cartão Exemplo Visa - final 1111;;;;;R$ 150,00;;04/01/2027;',
  ';;;;;;;;;',
  ';Lançamentos;;;;;;;;',
  ';Data;Lançamento;Parcelamento;Valor;;Titularidade;Nome;Tipo do cartão;Número do cartão',
  ';31/03/2026;Loja A Sao Paulo;Parcela 9 de 10;R$ 100,00;;Adicional;Fulana;Físico;****2222',
  ';25/11/2026;Padaria B;;R$ 40,00;;Titular;Fulano;Físico;****1111',
  ';26/11/2026;Posto C;;R$ 10,00;;Titular;Fulano;Virtual recorrente;****3333',
  ';;;Subtotal  ;R$ 150,00;;;;;',
].join('\r\n')

describe('lerFaturaCsv', () => {
  it('lê mês, cartões, lançamentos e subtotal', () => {
    const f = lerFaturaCsv(CSV)
    expect(f.mesFatura).toBe('2027-01-01')
    expect(f.cartoes).toEqual([{ final: '1111', valorCentavos: 15000, vencimento: '2027-01-04' }])
    expect(f.subtotalCentavos).toBe(15000)
    expect(f.lancamentos).toHaveLength(3)
    expect(f.lancamentos[0]).toMatchObject({
      data: '2026-03-31',
      descricao: 'Loja A Sao Paulo',
      parcela: { numero: 9, total: 10 },
      valorCentavos: 10000,
      final: '2222',
      titularidade: 'Adicional',
    })
    expect(f.lancamentos[1].parcela).toBeNull()
    expect(f.lancamentos[2].final).toBe('3333')
  })

  it('soma dos lançamentos bate com o subtotal', () => {
    const f = lerFaturaCsv(CSV)
    const soma = f.lancamentos.reduce((s, l) => s + l.valorCentavos, 0)
    expect(soma).toBe(f.subtotalCentavos)
  })

  it('aceita BOM e fim de linha LF', () => {
    const f = lerFaturaCsv('﻿' + CSV.replace(/\r\n/g, '\n'))
    expect(f.lancamentos).toHaveLength(3)
    expect(f.mesFatura).toBe('2027-01-01')
  })

  it('lê as linhas depois de linha em branco, subtotal ou de um segundo bloco de lançamentos', () => {
    const extra = [
      ';;;;;;;;;',
      ';Lançamentos internacionais;;;;;;;;',
      ';Data;Lançamento;Parcelamento;Valor;;Titularidade;Nome;Tipo do cartão;Número do cartão',
      ';27/11/2026;Loja D;;R$ 20,00;;Titular;Fulano;Físico;****1111',
      ';;;;;;;;;',
      ';28/11/2026;Loja E;Parcela 1 de 2;R$ 5,50;;Titular;Fulano;Físico;****1111',
    ]
    const f = lerFaturaCsv([CSV, ...extra].join('\r\n'))
    expect(f.lancamentos.map((l) => l.descricao)).toEqual(['Loja A Sao Paulo', 'Padaria B', 'Posto C', 'Loja D', 'Loja E'])
    expect(f.lancamentos[4]).toMatchObject({ valorCentavos: 550, parcela: { numero: 1, total: 2 }, final: '1111' })
  })

  it('arquivo sem lista de lançamentos devolve listas vazias', () => {
    const f = lerFaturaCsv('vazio;\nsem nada')
    expect(f.lancamentos).toEqual([])
    expect(f.cartoes).toEqual([])
    expect(f.mesFatura).toBeNull()
  })
})

describe('decodificarArquivo', () => {
  it('lê Windows-1252 quando não é UTF-8 válido', () => {
    // "Lançamento" em Windows-1252: 'ç' = 0xE7, 'ã' = 0xE3
    const bytes = new Uint8Array([0x4c, 0x61, 0x6e, 0xe7, 0x61, 0x6d, 0x65, 0x6e, 0x74, 0x6f])
    expect(decodificarArquivo(bytes.buffer)).toBe('Lançamento')
  })

  it('lê UTF-8 normalmente', () => {
    const bytes = new TextEncoder().encode('Lançamento')
    expect(decodificarArquivo(bytes.buffer)).toBe('Lançamento')
  })
})
