import { describe, expect, it } from 'vitest'
import {
  analisarFatura,
  calcularFatura,
  datasDaFatura,
  dividirValor,
  estaNaMargem,
  gerarParcelas,
  rotuloMesFatura,
  somarMesesFatura,
} from './parcelas'

describe('dividirValor', () => {
  it('100,00 em 3x = 33,34 + 33,33 + 33,33', () => {
    expect(dividirValor(10000, 3)).toEqual([3334, 3333, 3333])
  })
  it('à vista gera uma parcela', () => {
    expect(dividirValor(999, 1)).toEqual([999])
  })
  it('a soma sempre bate', () => {
    for (const [v, n] of [[1, 3], [10001, 7], [99999, 12], [5, 5]]) {
      expect(dividirValor(v, n).reduce((a, b) => a + b, 0)).toBe(v)
    }
  })
  it('rejeita valores inválidos', () => {
    expect(() => dividirValor(0, 1)).toThrow()
    expect(() => dividirValor(10.5, 1)).toThrow()
    expect(() => dividirValor(100, 0)).toThrow()
  })
})

describe('calcularFatura', () => {
  const c512 = { dia_fechamento: 5, dia_vencimento: 12 }

  it('fechamento 5 / vencimento 12: dia 4 cai no mês corrente', () => {
    const f = calcularFatura('2026-11-04', c512)
    expect(f.mesFatura).toBe('2026-11-01')
    expect(f.fechamento).toBe('2026-11-05')
    expect(f.vencimento).toBe('2026-11-12')
  })

  it('fechamento 5 / vencimento 12: dias 5 e 6 caem no mês seguinte', () => {
    for (const d of ['2026-11-05', '2026-11-06']) {
      const f = calcularFatura(d, c512)
      expect(f.mesFatura).toBe('2026-12-01')
      expect(f.vencimento).toBe('2026-12-12')
    }
  })

  it('fechamento 28 / vencimento 5: vencimento no mês seguinte ao fechamento', () => {
    const c = { dia_fechamento: 28, dia_vencimento: 5 }
    const f = calcularFatura('2026-11-10', c)
    expect(f.fechamento).toBe('2026-11-28')
    expect(f.vencimento).toBe('2026-12-05')
    expect(f.mesFatura).toBe('2026-12-01')
    // Compra depois do fechamento: fecha em dezembro, vence em janeiro (virada de ano).
    const g = calcularFatura('2026-11-29', c)
    expect(g.fechamento).toBe('2026-12-28')
    expect(g.vencimento).toBe('2027-01-05')
    expect(rotuloMesFatura(g.mesFatura)).toBe('jan/27')
  })

  it('vencimento 31 em fevereiro cai no último dia do mês', () => {
    const c = { dia_fechamento: 20, dia_vencimento: 31 }
    expect(calcularFatura('2027-02-10', c).vencimento).toBe('2027-02-28')
    expect(calcularFatura('2028-02-10', c).vencimento).toBe('2028-02-29') // bissexto
    expect(calcularFatura('2027-01-25', c).vencimento).toBe('2027-02-28')
  })

  it('fechamento 31 em fevereiro usa o último dia como fechamento', () => {
    const c = { dia_fechamento: 31, dia_vencimento: 10 }
    expect(calcularFatura('2027-02-27', c).fechamento).toBe('2027-02-28')
    expect(calcularFatura('2027-02-27', c).mesFatura).toBe('2027-03-01')
    expect(calcularFatura('2027-02-28', c).fechamento).toBe('2027-03-31')
    expect(calcularFatura('2027-02-28', c).mesFatura).toBe('2027-04-01')
  })

  it('virada de ano', () => {
    const f = calcularFatura('2026-12-20', { dia_fechamento: 15, dia_vencimento: 22 })
    expect(f.mesFatura).toBe('2027-01-01')
    expect(f.vencimento).toBe('2027-01-22')
    expect(f.fechamento).toBe('2027-01-15')
  })

  it('exemplo da especificação: fatura jan/27 vence em 10/01/2027', () => {
    const f = calcularFatura('2026-12-20', { dia_fechamento: 3, dia_vencimento: 10 })
    expect(rotuloMesFatura(f.mesFatura)).toBe('jan/27')
    expect(f.vencimento).toBe('2027-01-10')
  })
})

describe('margem de fechamento', () => {
  const c = { dia_fechamento: 5, dia_vencimento: 12, margem_alerta_dias: 3 }

  it('fechamento 5, margem 3: dias 2 a 8 na margem; 1 e 9 fora', () => {
    for (let d = 2; d <= 8; d++) expect(estaNaMargem(`2026-11-0${d}`, c)).toBe(true)
    expect(estaNaMargem('2026-11-01', c)).toBe(false)
    expect(estaNaMargem('2026-11-09', c)).toBe(false)
  })

  it('fechamento dia 1: considera a virada de mês', () => {
    const c1 = { dia_fechamento: 1, dia_vencimento: 8, margem_alerta_dias: 3 }
    expect(estaNaMargem('2026-11-29', c1)).toBe(true) // 2 dias antes de 01/12
    expect(estaNaMargem('2026-11-28', c1)).toBe(true) // 3 dias antes (nov tem 30)
    expect(estaNaMargem('2026-11-27', c1)).toBe(false)
    expect(estaNaMargem('2026-12-04', c1)).toBe(true)
    expect(estaNaMargem('2026-12-05', c1)).toBe(false)
    expect(estaNaMargem('2026-12-31', c1)).toBe(true) // virada de ano
  })

  it('fechamento dia 30: considera a virada de mês e fevereiro', () => {
    const c30 = { dia_fechamento: 30, dia_vencimento: 7, margem_alerta_dias: 3 }
    expect(estaNaMargem('2026-12-02', c30)).toBe(true) // 2 dias depois de 30/11
    expect(estaNaMargem('2026-12-03', c30)).toBe(true)
    expect(estaNaMargem('2026-12-04', c30)).toBe(false)
    expect(estaNaMargem('2027-03-03', c30)).toBe(true) // fechamento de fev = 28/02
    expect(estaNaMargem('2027-03-04', c30)).toBe(false)
  })

  it('margem padrão é 3', () => {
    expect(estaNaMargem('2026-11-08', { dia_fechamento: 5, dia_vencimento: 12 })).toBe(true)
    expect(estaNaMargem('2026-11-09', { dia_fechamento: 5, dia_vencimento: 12 })).toBe(false)
  })

  it('alternativa: mês seguinte antes do fechamento, anterior no dia ou depois', () => {
    const antes = analisarFatura('2026-11-04', c)
    expect(antes.calculada.mesFatura).toBe('2026-11-01')
    expect(antes.sentidoAlternativa).toBe('seguinte')
    expect(antes.alternativa.mesFatura).toBe('2026-12-01')
    expect(antes.alternativa.vencimento).toBe('2026-12-12')

    const no = analisarFatura('2026-11-05', c)
    expect(no.calculada.mesFatura).toBe('2026-12-01')
    expect(no.sentidoAlternativa).toBe('anterior')
    expect(no.alternativa.mesFatura).toBe('2026-11-01')
  })
})

describe('gerarParcelas', () => {
  const cartao = { dia_fechamento: 5, dia_vencimento: 12 }

  it('crédito 3x: meses consecutivos e vencimento do cartão', () => {
    const p = gerarParcelas({ valorCentavos: 10000, qtdParcelas: 3, data: '2026-11-20', credito: true, primeiraFatura: '2026-12-01', cartao })
    expect(p).toEqual([
      { numero: 1, valor_centavos: 3334, data_competencia: '2026-11-20', data_desembolso: '2026-12-12', mes_fatura: '2026-12-01' },
      { numero: 2, valor_centavos: 3333, data_competencia: '2026-11-20', data_desembolso: '2027-01-12', mes_fatura: '2027-01-01' },
      { numero: 3, valor_centavos: 3333, data_competencia: '2026-11-20', data_desembolso: '2027-02-12', mes_fatura: '2027-02-01' },
    ])
  })

  it('primeira_fatura escolhida manualmente desloca todas as parcelas', () => {
    const calc = calcularFatura('2026-11-04', cartao).mesFatura // nov/26
    const manual = somarMesesFatura(calc, 1) // dez/26
    const p = gerarParcelas({ valorCentavos: 30000, qtdParcelas: 3, data: '2026-11-04', credito: true, primeiraFatura: manual, cartao })
    expect(p.map((x) => x.mes_fatura)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01'])
    expect(p.map((x) => x.data_desembolso)).toEqual(['2026-12-12', '2027-01-12', '2027-02-12'])
  })

  it('vencimento 31 ao longo das parcelas', () => {
    const p = gerarParcelas({ valorCentavos: 300, qtdParcelas: 3, data: '2027-01-15', credito: true, primeiraFatura: '2027-01-01', cartao: { dia_fechamento: 20, dia_vencimento: 31 } })
    expect(p.map((x) => x.data_desembolso)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31'])
  })

  it('demais formas: 1 parcela na data da compra, sem fatura', () => {
    const p = gerarParcelas({ valorCentavos: 1500, qtdParcelas: 1, data: '2026-11-20', credito: false })
    expect(p).toEqual([{ numero: 1, valor_centavos: 1500, data_competencia: '2026-11-20', data_desembolso: '2026-11-20', mes_fatura: null }])
    expect(() => gerarParcelas({ valorCentavos: 1500, qtdParcelas: 2, data: '2026-11-20', credito: false })).toThrow()
  })

  it('datasDaFatura com vencimento igual ao fechamento vence no mês seguinte', () => {
    expect(datasDaFatura('2027-01-01', { dia_fechamento: 10, dia_vencimento: 10 })).toEqual({
      mesFatura: '2027-01-01', fechamento: '2026-12-10', vencimento: '2027-01-10',
    })
  })
})
