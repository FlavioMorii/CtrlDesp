import { describe, expect, it } from 'vitest'
import { contasParaForma, formVazio, montarPayload, montarPayloads, payloadParaForm, precisaConfirmarFatura, ratearPelaMesmaDivisao, type CtxFormas, type FormDespesa, type ParteForm } from './despesa'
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

describe('montarPayloads (compra dividida por grupo)', () => {
  const compraPix = () => ({ ...formVazio('compra', 'pix', 'bb-pix', 'eu'), data: '2026-11-20', valorTexto: '100,00' })
  const parte = (id: string, valorTexto: string, grupoId: string, subgrupoId: string | null, extra: Partial<ParteForm> = {}): ParteForm => ({ id, modo: 'valor', valorTexto, descricao: '', grupoId, subgrupoId, divisoes: [], ...extra })

  it('uma despesa por parte, cada uma com grupo e subgrupo próprios', () => {
    const r = montarPayloads({ ...compraPix(), dividirGrupos: true, partes: [parte('p1', '60,00', 'g1', 's1'), parte('p2', '40,00', 'g2', 's2')] }, ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payloads.map((p) => [p.id, p.valor_centavos, p.grupo_id, p.subgrupo_id])).toEqual([
      ['p1', 6000, 'g1', 's1'],
      ['p2', 4000, 'g2', 's2'],
    ])
  })

  it('as partes precisam somar exatamente o total', () => {
    const r = montarPayloads({ ...compraPix(), dividirGrupos: true, partes: [parte('p1', '60,00', 'g1', 's1'), parte('p2', '30,00', 'g2', 's2')] }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toContain('somam')
  })

  it('exige pelo menos duas partes', () => {
    const r = montarPayloads({ ...compraPix(), dividirGrupos: true, partes: [parte('p1', '100,00', 'g1', 's1')] }, ctx)
    expect(r.ok).toBe(false)
  })

  it('erro numa parte aponta qual é', () => {
    const r = montarPayloads({ ...compraPix(), dividirGrupos: true, partes: [parte('p1', '60,00', 'g1', 's1'), parte('p2', '40,00', 'g2', null)] }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toMatch(/^Parte 2:/)
  })

  it('sem divisão por grupo, continua gerando um payload só', () => {
    const r = montarPayloads({ ...compraPix(), grupoId: 'g1', subgrupoId: 's1' }, ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payloads).toHaveLength(1)
  })
})

describe('montarPayloads: partes por percentual e descrição própria', () => {
  const compra = () => ({ ...formVazio('compra', 'pix', 'bb-pix', 'eu'), data: '2026-11-20', valorTexto: '100,00' })
  const parte = (id: string, valorTexto: string, grupoId: string, subgrupoId: string | null, extra: Partial<ParteForm> = {}): ParteForm => ({
    id, modo: 'valor', valorTexto, descricao: '', grupoId, subgrupoId, divisoes: [], ...extra,
  })

  it('aceita percentual em uma parte e valor em outra', () => {
    const r = montarPayloads({ ...compra(), dividirGrupos: true, partes: [
      parte('p1', '75', 'g1', 's1', { modo: 'percentual', descricao: 'ração' }),
      parte('p2', '25,00', 'g2', 's2', { descricao: 'pet shop' }),
    ] }, ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payloads.map((p) => [p.valor_centavos, p.descricao])).toEqual([[7500, 'ração'], [2500, 'pet shop']])
  })

  it('percentuais que não fecham o total são recusados', () => {
    const r = montarPayloads({ ...compra(), dividirGrupos: true, partes: [
      parte('p1', '60', 'g1', 's1', { modo: 'percentual' }),
      parte('p2', '30', 'g2', 's2', { modo: 'percentual' }),
    ] }, ctx)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toContain('somam')
  })

  it('percentual acima de 100 é recusado', () => {
    const r = montarPayloads({ ...compra(), dividirGrupos: true, partes: [
      parte('p1', '120', 'g1', 's1', { modo: 'percentual' }),
      parte('p2', '', 'g2', 's2'),
    ] }, ctx)
    expect(r.ok).toBe(false)
  })
})

describe('montarPayloads (parte paga com vale)', () => {
  const compraCartao = () => ({
    ...base(),
    valorTexto: '100,00',
    qtdParcelas: 1,
    fatura: { mesFatura: '2026-12-01', confirmada: true },
  })

  it('gera a parte do cartão (total menos o vale) e a do vale, ligadas pelo mesmo compra_id', () => {
    const r = montarPayloads({ ...compraCartao(), vale: { valorTexto: '10,00', formaId: 'outro' } }, ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payloads).toHaveLength(2)
    const [cartao, vale] = r.payloads
    expect([cartao.valor_centavos, cartao.forma_pagamento_id, cartao.conta_id]).toEqual([9000, 'credito', 'master'])
    expect([vale.valor_centavos, vale.forma_pagamento_id, vale.conta_id, vale.qtd_parcelas]).toEqual([1000, 'outro', null, 1])
    expect(cartao.compra_id).toBe('id-1')
    expect(vale.compra_id).toBe('id-1')
    expect(vale.id).not.toBe(cartao.id)
    expect(vale.data).toBe(cartao.data)
    expect(vale.grupo_id).toBe(cartao.grupo_id)
  })

  it('o vale precisa ser menor que o total e ter forma', () => {
    const grande = montarPayloads({ ...compraCartao(), vale: { valorTexto: '100,00', formaId: 'outro' } }, ctx)
    expect(grande.ok).toBe(false)
    const semForma = montarPayloads({ ...compraCartao(), vale: { valorTexto: '10,00', formaId: null } }, ctx)
    expect(semForma.ok).toBe(false)
    if (!semForma.ok) expect(semForma.erro).toContain('forma do vale')
  })

  it('não combina com a divisão por grupo', () => {
    const r = montarPayloads({ ...compraCartao(), vale: { valorTexto: '10,00', formaId: 'outro' }, dividirGrupos: true }, ctx)
    expect(r.ok).toBe(false)
  })

  it('compra sem vale continua com compra_id nulo', () => {
    const r = montarPayloads(compraCartao(), ctx)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payloads[0].compra_id).toBeNull()
  })
})

describe('ratearPelaMesmaDivisao', () => {
  it('divide o valor na mesma proporção, somando exatamente', () => {
    const r = ratearPelaMesmaDivisao(101, [{ responsavel_id: 'A', valor_centavos: 450 }, { responsavel_id: 'B', valor_centavos: 450 }])
    expect(r.reduce((s, x) => s + x.valor_centavos, 0)).toBe(101)
    expect(r.map((x) => x.responsavel_id).sort()).toEqual(['A', 'B'])
  })

  it('quem tem zero na divisão sai', () => {
    expect(ratearPelaMesmaDivisao(100, [{ responsavel_id: 'A', valor_centavos: 900 }, { responsavel_id: 'B', valor_centavos: 0 }])).toEqual([{ responsavel_id: 'A', valor_centavos: 100 }])
  })
})

describe('compra com vale segue a divisão do cartão', () => {
  it('se o cartão é 100% de um terceiro, a parte do vale também é', () => {
    const r = montarPayloads({
      ...base(),
      valorTexto: '1000,00',
      qtdParcelas: 10,
      fatura: { mesFatura: '2026-12-01', confirmada: true },
      divisoes: [{ responsavelId: 'joao', modo: 'percentual', texto: '100' }],
      vale: { valorTexto: '100,00', formaId: 'outro' },
    }, ctx)
    if (!r.ok) throw new Error(r.erro)
    const [cartao, vale] = r.payloads
    expect(cartao.valor_centavos).toBe(90000)
    expect(cartao.rateios).toEqual([{ responsavel_id: 'joao', valor_centavos: 90000 }])
    expect(vale.valor_centavos).toBe(10000)
    expect(vale.rateios).toEqual([{ responsavel_id: 'joao', valor_centavos: 10000 }])
    expect(vale.parcelas[0].rateios).toEqual([{ responsavel_id: 'joao', valor_centavos: 10000 }])
  })
})

describe('edição: vale e divisão mantêm a despesa original na 1ª parte', () => {
  const ORIGINAL = 'orig'
  const CONFLITO = '2026-11-20T10:00:00+00:00'
  const edicao = (extra: Partial<FormDespesa>) => ({
    ...base(),
    id: ORIGINAL,
    atualizadoEmEsperado: CONFLITO,
    valorTexto: '1000,00',
    qtdParcelas: 1,
    formaId: 'outro',
    contaId: null,
    ...extra,
  })

  it('vale na edição: a despesa original fica com o cartão e a parte do vale é nova, na mesma compra', () => {
    const form = edicao({ formaId: 'credito', contaId: 'master', qtdParcelas: 10, fatura: { mesFatura: '2026-12-01', confirmada: true }, vale: { valorTexto: '100,00', formaId: 'outro' } })
    const r = montarPayloads(form, ctx)
    if (!r.ok) throw new Error(r.erro)
    const [cartao, vale] = r.payloads
    expect(cartao.id).toBe(ORIGINAL)
    expect(cartao.atualizado_em_esperado).toBe(CONFLITO)
    expect(cartao.compra_id).toBe(ORIGINAL)
    expect(vale.id).not.toBe(ORIGINAL)
    expect(vale.atualizado_em_esperado).toBeNull()
    expect(vale.compra_id).toBe(ORIGINAL)
  })

  it('divisão por grupo na edição: a 1ª parte é a original; as outras são novas e sem controle de conflito', () => {
    const r = montarPayloads(
      edicao({
        dividirGrupos: true,
        partes: [
          { id: ORIGINAL, modo: 'valor', valorTexto: '600,00', descricao: '', grupoId: 'g1', subgrupoId: 's1', divisoes: [] },
          { id: 'nova', modo: 'valor', valorTexto: '400,00', descricao: '', grupoId: 'g2', subgrupoId: 's2', divisoes: [] },
        ],
      }),
      ctx,
    )
    if (!r.ok) throw new Error(r.erro)
    expect(r.payloads.map((p) => [p.id, p.atualizado_em_esperado, p.valor_centavos])).toEqual([
      [ORIGINAL, CONFLITO, 60000],
      ['nova', null, 40000],
    ])
  })
})

describe('conta de destino de recarga', () => {
  const grupos = [
    { id: 'g', familia_id: 'f', nome: 'Gasto', ativo: true, conta_como_gasto: true },
    { id: 'gt', familia_id: 'f', nome: 'Transferência', ativo: true, conta_como_gasto: false },
  ]
  const ctxG = { ...ctx, contas: [...ctx.contas, conta('tag', 'pix')], grupos }
  const recarga = (extra: Partial<FormDespesa> = {}) => ({
    ...base(), grupoId: 'gt', valorTexto: '50', qtdParcelas: 1, formaId: 'credito', contaId: 'master', contaDestinoId: 'tag', ...extra,
  })

  it('grava a conta de destino quando o grupo não é gasto', () => {
    const r = montarPayload(recarga(), ctxG)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payload.conta_destino_id).toBe('tag')
  })
  it('descarta a conta de destino em grupo que é gasto', () => {
    const r = montarPayload(recarga({ grupoId: 'g' }), ctxG)
    if (!r.ok) throw new Error(r.erro)
    expect(r.payload.conta_destino_id).toBeNull()
  })
  it('recusa conta de destino igual à do lançamento', () => {
    const r = montarPayload(recarga({ contaDestinoId: 'master' }), ctxG)
    expect(r.ok).toBe(false)
  })
  it('carrega a conta de destino ao editar', () => {
    const r = montarPayload(recarga(), ctxG)
    if (!r.ok) throw new Error(r.erro)
    expect(payloadParaForm(r.payload, 'eu').contaDestinoId).toBe('tag')
  })
})
