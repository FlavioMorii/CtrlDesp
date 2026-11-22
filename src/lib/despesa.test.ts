import { describe, expect, it } from 'vitest'
import { contasParaForma, formVazio, montarPayload, payloadParaForm, precisaConfirmarFatura, type CtxFormas } from './despesa'
import type { Conta, FormaPagamento } from './tipos'

const forma = (id: string, tipo: FormaPagamento['tipo'], exige_conta = true): FormaPagamento => ({ id, familia_id: 'f', nome: id, tipo, exige_conta, ordem: 0, ativo: true })
const conta = (id: string, forma_pagamento_id: string, extra: Partial<Conta> = {}): Conta => ({
  id, familia_id: 'f', forma_pagamento_id, nome: id, dia_fechamento: null, dia_vencimento: null, margem_alerta_dias: 3, ativa: true, ...extra,
})

const ctx: CtxFormas = {
  formas: [forma('credito', 'credito'), forma('pix', 'avista'), forma('vr', 'avista'), forma('outro', 'avista', false)],
  contas: [
    conta('master', 'credito', { dia_fechamento: 5, dia_vencimento: 12 }),
    conta('bb-pix', 'pix'),
    conta('velha', 'pix', { ativa: false }),
    conta('cartao-vr', 'vr'),
  ],
}

function base() {
  return { ...formVazio('id-1', 'credito', 'master', 'eu'), data: '2026-11-20', grupoId: 'g', subgrupoId: 's' }
}

describe('contasParaForma', () => {
  it('lista só as contas filhas da forma e esconde inativas', () => {
    expect(contasParaForma(ctx.contas, 'credito').map((c) => c.id)).toEqual(['master'])
    expect(contasParaForma(ctx.contas, 'pix').map((c) => c.id)).toEqual(['bb-pix'])
    expect(contasParaForma(ctx.contas, 'pix', 'velha').map((c) => c.id)).toEqual(['bb-pix', 'velha'])
    expect(contasParaForma(ctx.contas, 'outro')).toEqual([])
  })
})

describe('montarPayload', () => {
  it('300,00 em 3x no Master com 100,00 do João', () => {
    const r = montarPayload({ ...base(), valorTexto: '300,00', qtdParcelas: 3, divisoes: [{ responsavelId: 'joao', modo: 'valor', texto: '100' }] }, ctx)
    if (!r.ok) throw new Error(r.erro)
    const p = r.payload
    expect(p.forma_pagamento_id).toBe('credito')
    expect(p.primeira_fatura).toBe('2026-12-01')
    expect(p.fatura_alterada_manual).toBe(false)
    expect(p.rateios).toEqual([{ responsavel_id: 'joao', valor_centavos: 10000 }, { responsavel_id: 'eu', valor_centavos: 20000 }])
    expect(p.parcelas.map((x) => x.mes_fatura)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01'])
    for (const x of p.parcelas) expect(x.rateios.reduce((s, r2) => s + r2.valor_centavos, 0)).toBe(x.valor_centavos)
  })

  it('na margem exige confirmação; escolha manual marca alterada e desloca parcelas', () => {
    const f = { ...base(), data: '2026-11-04', valorTexto: '90', qtdParcelas: 2 }
    expect(precisaConfirmarFatura(f, ctx)).toBe(true)
    expect(montarPayload(f, ctx).ok).toBe(false)
    const r = montarPayload({ ...f, fatura: { mesFatura: '2026-12-01', confirmada: true } }, ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payload.fatura_confirmada).toBe(true)
    expect(r.payload.fatura_alterada_manual).toBe(true)
    expect(r.payload.parcelas.map((x) => x.mes_fatura)).toEqual(['2026-12-01', '2027-01-01'])
  })

  it('forma à vista criada pelo usuário: uma parcela, sem fatura, parcelas forçadas a 1', () => {
    const r = montarPayload({ ...base(), formaId: 'vr', contaId: 'cartao-vr', valorTexto: '15', qtdParcelas: 5 }, ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payload.qtd_parcelas).toBe(1)
    expect(r.payload.primeira_fatura).toBeNull()
    expect(r.payload.parcelas).toEqual([
      { numero: 1, valor_centavos: 1500, data_competencia: '2026-11-20', data_desembolso: '2026-11-20', mes_fatura: null, rateios: [{ responsavel_id: 'eu', valor_centavos: 1500 }] },
    ])
  })

  it('forma que não exige conta aceita conta vazia', () => {
    const r = montarPayload({ ...base(), formaId: 'outro', contaId: null, valorTexto: '10' }, ctx)
    expect(r.ok).toBe(true)
  })

  it('validações', () => {
    expect(montarPayload({ ...base(), valorTexto: '' }, ctx).ok).toBe(false)
    expect(montarPayload({ ...base(), valorTexto: '10', formaId: null }, ctx).ok).toBe(false)
    expect(montarPayload({ ...base(), valorTexto: '10', grupoId: null }, ctx).ok).toBe(false)
    expect(montarPayload({ ...base(), valorTexto: '10', formaId: 'pix', contaId: null }, ctx).ok).toBe(false)
    // conta de outra forma
    expect(montarPayload({ ...base(), valorTexto: '10', formaId: 'pix', contaId: 'master' }, ctx).ok).toBe(false)
    expect(montarPayload({ ...base(), valorTexto: '10', divisoes: [{ responsavelId: 'joao', modo: 'valor', texto: '11' }] }, ctx).ok).toBe(false)
  })

  it('ida e volta payload → form → payload', () => {
    const r = montarPayload({ ...base(), valorTexto: '100', qtdParcelas: 3, divisoes: [{ responsavelId: 'joao', modo: 'percentual', texto: '50' }] }, ctx)
    if (!r.ok) throw new Error(r.erro)
    const f = payloadParaForm(r.payload, 'eu')
    expect(f.formaId).toBe('credito')
    expect(f.responsavelPadraoId).toBe('eu')
    expect(f.divisoes).toEqual([{ responsavelId: 'joao', modo: 'valor', texto: '50,00' }])
    const r2 = montarPayload(f, ctx)
    if (!r2.ok) throw new Error(r2.erro)
    expect(r2.payload.rateios).toEqual(r.payload.rateios)
    expect(r2.payload.parcelas).toEqual(r.payload.parcelas)
  })
})
