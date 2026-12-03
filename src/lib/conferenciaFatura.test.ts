import { describe, expect, it } from 'vitest'
import { lerFaturaCsv } from './faturaCsv'
import { alertasVencimento, chaveDoExtrato, compararFatura, divergencias, lancamentoParaSugestao, type LancamentoApp, type VinculoSalvo } from './conferenciaFatura'

const CSV = [
  ';Fatura Aberta - Janeiro/2027;;;;;;;;',
  ';Data;Lançamento;Parcelamento;Valor;;Titularidade;Nome;Tipo do cartão;Número do cartão',
  ';31/03/2026;Loja A;Parcela 9 de 10;R$ 100,00;;Adicional;Fulana;Físico;****2222',
  ';25/11/2026;Padaria B;;R$ 40,00;;Titular;Fulano;Físico;****1111',
  ';26/11/2026;Posto C;;R$ 10,00;;Titular;Fulano;Virtual recorrente;****3333',
  ';27/11/2026;Loja D;Parcela 2 de 3;R$ 25,00;;Titular;Fulano;Físico;****1111',
].join('\n')

const app = (p: Partial<LancamentoApp> & Pick<LancamentoApp, 'id' | 'final' | 'valorCentavos'>): LancamentoApp => ({
  despesaId: 'd-' + p.id,
  numero: 1,
  total: 1,
  data: '2026-11-01',
  loja: null,
  mesFatura: '2027-01-01',
  valorCompraCentavos: p.valorCentavos,
  ...p,
})

describe('compararFatura', () => {
  it('confere por cartão, valor e parcela; aponta o que falta dos dois lados', () => {
    const fatura = lerFaturaCsv(CSV)
    const lancApp: LancamentoApp[] = [
      app({ id: 'a', final: '2222', valorCentavos: 10000, numero: 9, total: 10, data: '2026-03-31' }),
      app({ id: 'b', final: '1111', valorCentavos: 4000 }),
      app({ id: 'x', final: '1111', valorCentavos: 9999 }),
    ]
    const r = compararFatura(fatura, lancApp, new Set(['2222', '1111']))
    expect(r.conferidos).toBe(2)
    expect(r.naoLancados.map((l) => l.descricao)).toEqual(['Posto C', 'Loja D'])
    expect(r.naoNoExtrato.map((a) => a.id)).toEqual(['x'])
    expect(r.finaisSemCadastro).toEqual(['3333'])
  })

  it('a mesma parcela de um cartão não confere com o valor de outro', () => {
    const fatura = lerFaturaCsv(CSV)
    const r = compararFatura(fatura, [app({ id: 'a', final: '9999', valorCentavos: 4000 })], new Set())
    expect(r.conferidos).toBe(0)
    expect(r.naoNoExtrato).toHaveLength(1)
  })

  it('soma do extrato e do app', () => {
    const fatura = lerFaturaCsv(CSV)
    const r = compararFatura(fatura, [app({ id: 'b', final: '1111', valorCentavos: 4000 })], new Set(['1111']))
    expect(r.somaExtratoCentavos).toBe(10000 + 4000 + 1000 + 2500)
    expect(r.somaAppCentavos).toBe(4000)
  })

  it('vínculo salvo é aplicado antes do pareamento automático, mesmo com valores diferentes', () => {
    const fatura = lerFaturaCsv(CSV)
    const l = fatura.lancamentos[1] // Padaria B, 4000
    const a = app({ id: 'x', despesaId: 'dx', final: '1111', valorCentavos: 9999 })
    const vinc: VinculoSalvo = { id: 'v1', chave_extrato: chaveDoExtrato(l), despesa_id: 'dx', numero: 1, divergente: true, resumo: '' }
    const r = compararFatura(fatura, [a], new Set(['1111']), [vinc])
    expect(r.vinculadosSalvos).toBe(1)
    expect(r.naoLancados).not.toContain(l)
    expect(r.naoNoExtrato).toEqual([])
  })

  it('vínculo cuja parcela sumiu do app é ignorado', () => {
    const fatura = lerFaturaCsv(CSV)
    const l = fatura.lancamentos[1]
    const vinc: VinculoSalvo = { id: 'v1', chave_extrato: chaveDoExtrato(l), despesa_id: 'apagada', numero: 1, divergente: false, resumo: '' }
    const r = compararFatura(fatura, [app({ id: 'b', final: '1111', valorCentavos: 4000 })], new Set(['1111']), [vinc])
    expect(r.vinculadosSalvos).toBe(0)
    expect(r.conferidos).toBe(1) // o pareamento automático ainda confere pelo valor
  })
})

describe('chaveDoExtrato', () => {
  it('é a mesma em exportações diferentes e ignora acento e caixa da descrição', () => {
    const f1 = lerFaturaCsv(CSV).lancamentos[1]
    const outra = lerFaturaCsv(CSV.replace('Padaria B', 'PADARIA  b')).lancamentos[1]
    expect(chaveDoExtrato(f1)).toBe(chaveDoExtrato(outra))
    expect(chaveDoExtrato(f1)).not.toBe(chaveDoExtrato(lerFaturaCsv(CSV).lancamentos[0]))
  })
})

describe('divergências e sugestão de lançamento', () => {
  const fatura = lerFaturaCsv(CSV)
  const l = fatura.lancamentos[1] // Padaria B, 4000, cartão 1111, sem parcela
  const parcelada = fatura.lancamentos[3] // Loja D, 2500, parcela 2 de 3, cartão 1111

  it('nenhuma diferença quando batem; valor, cartão e parcela quando não', () => {
    expect(divergencias(l, app({ id: 'b', final: '1111', valorCentavos: 4000 }))).toEqual([])
    expect(divergencias(l, app({ id: 'x', final: '1111', valorCentavos: 9999 }))).toHaveLength(1)
    expect(divergencias(l, app({ id: 'z', final: '2222', valorCentavos: 4000 }))[0]).toContain('cartão')
    expect(divergencias(parcelada, app({ id: 'b', final: '1111', valorCentavos: 2500 })).some((m) => m.startsWith('parcela'))).toBe(true)
  })

  it('sugestão a partir da linha do extrato, com parcela estimada pelo total', () => {
    // Parcela 2 de 3 cai na fatura de janeiro/2027: a 1ª parcela é a de dezembro/2026.
    const s = lancamentoParaSugestao(parcelada, [{ id: 'c1', ultimos_digitos: '1111', forma_pagamento_id: 'credito' }], '2027-01-01')
    expect(s).toMatchObject({ valorTexto: '75,00', data: '2026-11-27', loja: 'Loja D', formaId: 'credito', contaId: 'c1', parcelas: 3, primeiraFatura: '2026-12-01' })
    expect(s.avisos.some((x) => x.includes('Parcela 2 de 3'))).toBe(true)
  })

  it('sugestão sem cartão cadastrado avisa e deixa forma e conta vazias', () => {
    const s = lancamentoParaSugestao(l, [], '2027-01-01')
    expect(s).toMatchObject({ formaId: null, contaId: null, parcelas: 1, valorTexto: '40,00' })
    expect(s.avisos[0]).toContain('1111')
  })
})

describe('parcela em fatura vizinha e vencimento do cadastro', () => {
  const fatura = lerFaturaCsv(CSV) // fatura de 2027-01

  it('parcela que o app lança no mês seguinte confere, mas aparece como outra fatura', () => {
    const a = app({ id: 'b', final: '1111', valorCentavos: 4000, mesFatura: '2027-02-01' })
    const r = compararFatura(fatura, [a], new Set(['1111']))
    expect(r.conferidos).toBe(1)
    expect(r.emOutraFatura.map((x) => x.app.id)).toEqual(['b'])
    expect(r.naoNoExtrato).toEqual([])
  })

  it('parcela de outra fatura que não casa com nada não entra como divergência desta fatura', () => {
    const r = compararFatura(fatura, [app({ id: 'z', final: '1111', valorCentavos: 7777, mesFatura: '2026-12-01' })], new Set(['1111']))
    expect(r.naoNoExtrato).toEqual([])
    expect(r.somaAppCentavos).toBe(0)
  })

  it('a parcela da fatura certa é preferida à de outra fatura com o mesmo valor', () => {
    const noMes = app({ id: 'certa', final: '1111', valorCentavos: 4000, mesFatura: '2027-01-01' })
    const vizinha = app({ id: 'vizinha', final: '1111', valorCentavos: 4000, mesFatura: '2027-02-01' })
    const r = compararFatura(fatura, [vizinha, noMes], new Set(['1111']))
    expect(r.emOutraFatura).toEqual([])
    expect(r.naoNoExtrato).toEqual([])
  })

  it('avisa quando o vencimento do arquivo difere do cadastro do cartão', () => {
    const cartoes = [{ final: '1111', valorCentavos: null, vencimento: '2027-01-04' }, { final: '2222', valorCentavos: null, vencimento: '2027-01-10' }]
    const contas = [
      { id: 'v', nome: 'Visa', ultimos_digitos: '1111', dia_vencimento: 12 },
      { id: 'm', nome: 'Master', ultimos_digitos: '2222', dia_vencimento: 10 },
    ]
    const avisos = alertasVencimento(cartoes, contas)
    expect(avisos).toHaveLength(1)
    expect(avisos[0]).toContain('dia 4')
    expect(avisos[0]).toContain('tem 12')
  })
})

describe('fatura fechada, parcelas com o mesmo valor e linhas ignoradas', () => {
  const FECHADA = [
    ';Fatura Fechada - Novembro/2026;;;;;;;;',
    ';Cartão;;;;;Valor;;Vencimento;',
    ';Cartão Visa - final 5646;;;;;R$ 557,58;;01/12/2026;',
    ';Data;Lançamento;Parcelamento;Valor;;Titularidade;Nome;Tipo do cartão;Número do cartão',
    ';03/11/2026;Jim.com Loja;Parcela 8 de 10;R$ 557,58;;Adicional;Fulana;Físico;****5646',
    ';03/11/2026;Pagamento Débito Automático;;R$ -1.000,00;;Titular;Fulano;Físico;****5646',
  ].join('\n')

  it('o mês da conferência é o do vencimento, não o do título da fatura', () => {
    const f = lerFaturaCsv(FECHADA)
    expect(f.mesFatura).toBe('2026-11-01')
    expect(f.mesVencimento).toBe('2026-12-01')
  })

  it('a parcela 8/10 não é trocada pela 7/10 de mesmo valor', () => {
    const f = lerFaturaCsv(FECHADA)
    const p7 = app({ id: 'p7', despesaId: 'd', final: '5646', valorCentavos: 55758, numero: 7, total: 10, mesFatura: '2026-12-01' })
    const p9 = app({ id: 'p9', despesaId: 'd', final: '5646', valorCentavos: 55758, numero: 9, total: 10, mesFatura: '2026-12-01' })
    const r = compararFatura(f, [p7, p9], new Set(['5646']), [], new Set([chaveDoExtrato(f.lancamentos[1])]))
    expect(r.conferidos).toBe(0)
    expect(r.naoLancados).toHaveLength(1)
    expect(r.naoNoExtrato.map((x) => x.id)).toEqual(['p7', 'p9'])
  })

  it('parcela 8/10 com valor diferente vira sugestão, sem ser pareada', () => {
    const f = lerFaturaCsv(FECHADA)
    const p8 = app({ id: 'p8', despesaId: 'd', final: '5646', valorCentavos: 60000, numero: 8, total: 10, mesFatura: '2026-12-01' })
    const p7 = app({ id: 'p7', despesaId: 'd', final: '5646', valorCentavos: 55758, numero: 7, total: 10, mesFatura: '2026-12-01' })
    const r = compararFatura(f, [p8, p7], new Set(['5646']), [], new Set([chaveDoExtrato(f.lancamentos[1])]))
    expect(r.conferidos).toBe(0)
    expect(r.sugestoes.map((s) => s.app.id)).toEqual(['p8'])
    expect(r.naoNoExtrato.map((x) => x.id).sort()).toEqual(['p7', 'p8'])
  })

  it('linha ignorada sai da conferência e das somas, e é contada', () => {
    const f = lerFaturaCsv(FECHADA)
    const r = compararFatura(f, [], new Set(['5646']), [], new Set([chaveDoExtrato(f.lancamentos[1])]))
    expect(r.ignorados).toBe(1)
    expect(r.naoLancados.map((l) => l.descricao)).toEqual(['Jim.com Loja'])
    expect(r.somaExtratoCentavos).toBe(55758)
  })
})
