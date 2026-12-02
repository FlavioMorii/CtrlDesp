import { describe, expect, it } from 'vitest'
import { montarAcompanhamento, type PlanoRecebimento } from './planosRecebimento'

const plano = (over: Partial<PlanoRecebimento> = {}): PlanoRecebimento => ({
  id: 'p1',
  responsavel_id: 'joao',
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
