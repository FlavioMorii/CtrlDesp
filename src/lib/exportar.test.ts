import { describe, expect, it } from 'vitest'
import { campoCsv, dataCsv, montarCsv, reaisCsv, type DespesaExport, type NomesExport } from './exportar'

const nomes: NomesExport = {
  grupo: () => 'Alimentação', subgrupo: () => 'Mercado', forma: () => 'Pix', conta: () => 'Carteira', responsavel: (id) => (id === 'eu' ? 'Eu' : 'Maria'), lancadoPor: () => 'Eu',
}

describe('exportação CSV', () => {
  it('escapa ponto e vírgula, aspas e quebras de linha', () => {
    expect(campoCsv('a;b')).toBe('"a;b"')
    expect(campoCsv('diz "oi"')).toBe('"diz ""oi"""')
    expect(campoCsv('linha\nnova')).toBe('"linha\nnova"')
    expect(campoCsv('simples')).toBe('simples')
    expect(campoCsv(null)).toBe('')
  })
  it('valores em reais com vírgula decimal e datas em dd/mm/aaaa', () => {
    expect(reaisCsv(123456)).toBe('1234,56')
    expect(reaisCsv(5)).toBe('0,05')
    expect(dataCsv('2026-03-07')).toBe('07/03/2026')
  })
  it('monta cabeçalho e uma linha por despesa, com a divisão', () => {
    const d: DespesaExport = {
      id: '1', data: '2026-03-07', valor_centavos: 10050, loja: 'Mercado X', descricao: 'compras; extra', qtd_parcelas: 1,
      grupo_id: 'g', subgrupo_id: 's', forma_pagamento_id: 'f', conta_id: 'c', usuario_id: 'u',
      despesa_rateios: [{ responsavel_id: 'eu', valor_centavos: 5000 }, { responsavel_id: 'maria', valor_centavos: 5050 }],
    }
    const csv = montarCsv([d], nomes).split('\r\n')
    expect(csv[0]).toBe('Data;Valor (R$);Loja;Descrição;Grupo;Subgrupo;Forma de pagamento;Conta;Parcelas;Lançado por;Divisão (R$)')
    expect(csv[1]).toBe('07/03/2026;100,50;Mercado X;"compras; extra";Alimentação;Mercado;Pix;Carteira;1x;Eu;Eu: 50,00 | Maria: 50,50')
  })
})
