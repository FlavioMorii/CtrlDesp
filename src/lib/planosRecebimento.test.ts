import { describe, expect, it } from 'vitest'
import { montarAcompanhamento, semCompraComPlano, type PlanoRecebimento } from './planosRecebimento'

const plano = (over: Partial<PlanoRecebimento> = {}): PlanoRecebimento => ({
  id: 'p1',
  responsavel_id: 'joao',
  compra_id: null,
  descricao: null,
  valor_total_centavos: 100000,
  parcelas: 12,
  primeira_data: '2027-01-04',
  ...over,
})

describe('montarAcompanhamento', () => {
  it('divide o total em parcelas com a sobra na 1ª, e as datas no mesmo dia de cada mês', () => {
    const a = montarAcompanhamento(plano(), [], '2026-12-15')
    expect(a.linhas).toHaveLength(12)
    expect(a.linhas[0].valor_centavos).toBe(8337)
    expect(a.linhas[1].valor_centavos).toBe(8333)
    expect(a.linhas.reduce((s, l) => s + l.valor_centavos, 0)).toBe(100000)
    expect(a.linhas[0].data).toBe('2027-01-04')
    expect(a.linhas[11].data).toBe('2027-12-04')
  })

  it('pagamentos quitam as parcelas em ordem, e a parte que sobra fica parcial', () => {
    const a = montarAcompanhamento(plano(), [
      { valor_centavos: 8337, data: '2027-01-10' },
      { valor_centavos: 1000, data: '2027-02-02' },
    ], '2027-02-15')
    expect(a.linhas[0].situacao).toBe('pago')
    expect(a.linhas[1].situacao).toBe('parcial')
    expect(a.linhas[1].pago_centavos).toBe(1000)
    expect(a.pagoCentavos).toBe(9337)
  })

  it('parcela com vencimento passado e sem pagamento está atrasada; a futura, a vencer', () => {
    const a = montarAcompanhamento(plano(), [], '2027-03-15')
    expect(a.linhas[1].situacao).toBe('atrasado') // 04/02 já passou
    expect(a.linhas[2].situacao).toBe('atrasado') // 04/03 já passou
    expect(a.linhas[3].situacao).toBe('a vencer') // 04/04
    expect(a.atrasadas).toBe(3)
  })

  it('pagamentos anteriores ao mês da primeira parcela não entram no plano', () => {
    const a = montarAcompanhamento(plano(), [{ valor_centavos: 50000, data: '2026-11-30' }], '2026-12-15')
    expect(a.pagoCentavos).toBe(0)
    expect(a.linhas[0].situacao).toBe('a vencer')
  })

  it('dia 31 vira o último dia dos meses curtos', () => {
    const a = montarAcompanhamento(plano({ primeira_data: '2027-01-31', parcelas: 2, valor_total_centavos: 2000 }), [], '2027-01-01')
    expect(a.linhas[1].data).toBe('2027-02-28')
  })
})

describe('compra com plano', () => {
  const item = (resp: string, despesa: { id: string; compra_id?: string | null }) => ({ responsavel_id: resp, parcela: { despesa } })

  it('parcelas da compra coberta pelo plano do mesmo terceiro saem da lista', () => {
    const itens = [
      item('joao', { id: 'd1', compra_id: 'c1' }),
      item('joao', { id: 'd2', compra_id: 'c1' }),
      item('joao', { id: 'd3', compra_id: null }),
      item('maria', { id: 'd4', compra_id: 'c1' }),
    ]
    const r = semCompraComPlano(itens, [{ responsavel_id: 'joao', compra_id: 'c1' }])
    expect(r.map((x) => x.parcela.despesa.id)).toEqual(['d3', 'd4'])
  })

  it('compra sem compra_id usa a própria despesa como chave', () => {
    const itens = [item('joao', { id: 'd9', compra_id: null })]
    expect(semCompraComPlano(itens, [{ responsavel_id: 'joao', compra_id: 'd9' }])).toEqual([])
  })

  it('planos antigos (sem compra) não escondem parcelas', () => {
    const itens = [item('joao', { id: 'd1', compra_id: 'c1' })]
    expect(semCompraComPlano(itens, [{ responsavel_id: 'joao', compra_id: null }])).toHaveLength(1)
  })

  it('pagamentos do plano podem ser de antes do mês da 1ª parcela quando não se aplica o filtro de início', () => {
    const plano = { id: 'p', responsavel_id: 'joao', compra_id: 'c1', descricao: null, valor_total_centavos: 100000, parcelas: 2, primeira_data: '2027-01-04' }
    const pagos = [{ valor_centavos: 50000, data: '2026-10-01' }]
    expect(montarAcompanhamento(plano, pagos, '2027-02-01', false).pagoCentavos).toBe(50000)
    expect(montarAcompanhamento(plano, pagos, '2027-02-01').pagoCentavos).toBe(0)
  })
})
