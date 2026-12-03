import { describe, expect, it } from 'vitest'
import { lerFaturaCsv } from './faturaCsv'
import { agruparVinculos, chaveDoExtrato, compararFatura, comprasDivididas, divergencias, lancamentoParaSugestao, type LancamentoApp, type VinculoSalvo } from './conferenciaFatura'

const CSV = [
  ';Fatura Aberta - Janeiro/2027;;;;;;;;',
  ';Data;Lançamento;Parcelamento;Valor;;Titularidade;Nome;Tipo do cartão;Número do cartão',
  ';25/11/2026;MERCADO*XYZ;;R$ 100,00;;Titular;Fulano;Físico;****1111',
  ';26/11/2026;Posto C;;R$ 10,00;;Titular;Fulano;Virtual;****7777',
].join('\n')

const app = (p: Partial<LancamentoApp> & Pick<LancamentoApp, 'id' | 'final' | 'valorCentavos'>): LancamentoApp => ({
  despesaId: 'd-' + p.id,
  numero: 1,
  total: 1,
  data: '2026-11-25',
  loja: null,
  mesFatura: '2027-01-01',
  valorCompraCentavos: p.valorCentavos,
  ...p,
})

describe('compra dividida em vários lançamentos', () => {
  it('sugere vincular as partes da mesma data cuja soma é a linha do extrato', () => {
    const fatura = lerFaturaCsv(CSV)
    const partes = [app({ id: 'a', final: '1111', valorCentavos: 6000 }), app({ id: 'b', final: '1111', valorCentavos: 4000 })]
    const r = compararFatura(fatura, partes, new Set(['1111']))
    expect(r.conferidos).toBe(0)
    expect(r.sugestoesDivididas).toHaveLength(1)
    expect(r.sugestoesDivididas[0].apps.map((a) => a.id)).toEqual(['a', 'b'])
    expect(divergencias(r.sugestoesDivididas[0].linha, partes)).toEqual([])
  })

  it('não sugere quando a soma não bate', () => {
    const fatura = lerFaturaCsv(CSV)
    const partes = [app({ id: 'a', final: '1111', valorCentavos: 6000 }), app({ id: 'b', final: '1111', valorCentavos: 3000 })]
    expect(compararFatura(fatura, partes, new Set(['1111'])).sugestoesDivididas).toEqual([])
  })

  it('vínculo salvo com várias parcelas confere a linha e tira todas da lista', () => {
    const fatura = lerFaturaCsv(CSV)
    const l = fatura.lancamentos[0]
    const partes = [app({ id: 'a', final: '1111', valorCentavos: 6000 }), app({ id: 'b', final: '1111', valorCentavos: 4000 })]
    const vinc = (id: string, despesa: string): VinculoSalvo => ({ id, chave_extrato: chaveDoExtrato(l), despesa_id: despesa, numero: 1, divergente: false, resumo: 'r' })
    const r = compararFatura(fatura, partes, new Set(['1111']), [vinc('v1', 'd-a'), vinc('v2', 'd-b')])
    expect(r.conferidos).toBe(1)
    expect(r.vinculadosSalvos).toBe(1)
    expect(r.naoNoExtrato).toEqual([])
    expect(agruparVinculos([vinc('v1', 'd-a'), vinc('v2', 'd-b')])).toEqual([{ chave: chaveDoExtrato(l), resumo: 'r', divergente: false, parcelas: 2 }])
  })

  it('lista as parcelas conferidas, por vínculo salvo e automaticamente', () => {
    const fatura = lerFaturaCsv(CSV)
    const l = fatura.lancamentos[0]
    const apps = [
      app({ id: 'a', final: '1111', valorCentavos: 6000 }),
      app({ id: 'b', final: '1111', valorCentavos: 4000 }),
      app({ id: 'c', final: '7777', valorCentavos: 1000, data: '2026-11-26' }),
      app({ id: 'd', final: '7777', valorCentavos: 999 }),
    ]
    const vinc = (id: string, despesa: string): VinculoSalvo => ({ id, chave_extrato: chaveDoExtrato(l), despesa_id: despesa, numero: 1, divergente: false, resumo: 'r' })
    const r = compararFatura(fatura, apps, new Set(['1111', '7777']), [vinc('v1', 'd-a'), vinc('v2', 'd-b')])
    expect(r.appsConferidos.map((a) => a.id).sort()).toEqual(['a', 'b', 'c'])
    expect(r.naoNoExtrato.map((a) => a.id)).toEqual(['d'])
  })

  it('ordena os vínculos salvos pela data do extrato, mais recentes primeiro', () => {
    const [l1, l2] = lerFaturaCsv(CSV).lancamentos
    const v = (id: string, chave: string, resumo: string): VinculoSalvo => ({ id, chave_extrato: chave, despesa_id: 'd-' + id, numero: 1, divergente: false, resumo })
    const g = agruparVinculos([v('2', chaveDoExtrato(l1), 'antigo'), v('1', chaveDoExtrato(l2), 'recente')])
    expect(g.map((x) => x.resumo)).toEqual(['recente', 'antigo'])
  })

  it('agrupa no app as parcelas de mesma data, cartão e parcela de despesas diferentes', () => {
    const g = comprasDivididas([
      app({ id: 'a', final: '1111', valorCentavos: 1 }),
      app({ id: 'b', final: '1111', valorCentavos: 2 }),
      app({ id: 'c', final: '1111', valorCentavos: 3, data: '2026-11-26' }),
    ])
    expect(g.map((x) => x.map((a) => a.id))).toEqual([['a', 'b']])
  })

  it('divergência com várias parcelas compara a soma', () => {
    const l = lerFaturaCsv(CSV).lancamentos[0]
    const m = divergencias(l, [app({ id: 'a', final: '1111', valorCentavos: 6000 }), app({ id: 'b', final: '1111', valorCentavos: 3000 })])
    expect(m).toHaveLength(1)
    expect(m[0]).toContain('soma de 2')
  })
})

describe('final extra do cartão (reemitido ou virtual)', () => {
  const canon = (f: string) => (f === '7777' ? '1111' : f)

  it('linha com o final extra confere com o cartão principal', () => {
    const fatura = lerFaturaCsv(CSV)
    const r = compararFatura(fatura, [app({ id: 'p', final: '1111', valorCentavos: 1000, data: '2026-11-26' })], new Set(['1111', '7777']), [], new Set(), canon)
    expect(r.conferidos).toBe(1)
    expect(r.finaisSemCadastro).toEqual([])
  })

  it('sem associar, o final aparece como não cadastrado', () => {
    const fatura = lerFaturaCsv(CSV)
    const r = compararFatura(fatura, [app({ id: 'p', final: '1111', valorCentavos: 1000, data: '2026-11-26' })], new Set(['1111']))
    expect(r.conferidos).toBe(0)
    expect(r.finaisSemCadastro).toEqual(['7777'])
  })

  it('divergência não aponta cartão diferente quando o final é extra', () => {
    const l = lerFaturaCsv(CSV).lancamentos[1]
    expect(divergencias(l, app({ id: 'p', final: '1111', valorCentavos: 1000 }), canon)).toEqual([])
  })

  it('sugestão de lançamento usa o cartão do final extra e o de-para da loja', () => {
    const fatura = lerFaturaCsv(CSV)
    const contas = [{ id: 'c1', ultimos_digitos: '1111', finais_extras: ['7777'], forma_pagamento_id: 'f' }]
    const s = lancamentoParaSugestao(fatura.lancamentos[1], contas, '2027-01-01', new Map([['postoc', 'Posto Central']]))
    expect(s.contaId).toBe('c1')
    expect(s.loja).toBe('Posto Central')
    expect(s.lojaOrigem).toBe('Posto C')
    expect(s.avisos).toEqual([])
  })
})
