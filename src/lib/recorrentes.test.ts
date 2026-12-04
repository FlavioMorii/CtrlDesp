import { describe, expect, it } from 'vitest'
import { dataDaOcorrencia, pendentesDoMes, ultimoValorConfirmado, valorDoMes, type MesResolvido, type Recorrente } from './recorrentes'

const base = (extra: Partial<Recorrente> = {}): Recorrente => ({
  id: 'r1', nome: 'Netflix', tipo: 'fixo', valor_centavos: 4590, dia_do_mes: 10, inicio: '2026-01-01', fim: null, ativo: true,
  modelo: { formaId: null, contaId: null, grupoId: null, subgrupoId: null, loja: '', descricao: '', divisoes: [] }, ...extra,
})

describe('dataDaOcorrencia', () => {
  it('usa o dia do mês e ajusta para o último dia quando o mês é mais curto', () => {
    expect(dataDaOcorrencia({ dia_do_mes: 10 }, '2026-03-01')).toBe('2026-03-10')
    expect(dataDaOcorrencia({ dia_do_mes: 31 }, '2026-02-01')).toBe('2026-02-28')
    expect(dataDaOcorrencia({ dia_do_mes: 31 }, '2028-02-01')).toBe('2028-02-29')
  })
})

describe('pendentesDoMes', () => {
  const hoje = '2026-05-20'
  it('aparece no mês até o mês atual, sem os já resolvidos', () => {
    const resolvidos: MesResolvido[] = [{ recorrente_id: 'r1', mes: '2026-03-01', status: 'confirmada', despesa_id: 'd', valor_centavos: 4590 }]
    expect(pendentesDoMes([base()], resolvidos, '2026-03-01', hoje)).toEqual([])
    expect(pendentesDoMes([base()], resolvidos, '2026-04-01', hoje).map((r) => r.id)).toEqual(['r1'])
  })
  it('não mostra meses futuros nem antes do início', () => {
    expect(pendentesDoMes([base()], [], '2026-06-01', hoje)).toEqual([])
    expect(pendentesDoMes([base({ inicio: '2026-04-01' })], [], '2026-03-01', hoje)).toEqual([])
  })
  it('respeita pausa (inativa) e encerramento (fim)', () => {
    expect(pendentesDoMes([base({ ativo: false })], [], '2026-04-01', hoje)).toEqual([])
    expect(pendentesDoMes([base({ fim: '2026-03-01' })], [], '2026-04-01', hoje)).toEqual([])
    expect(pendentesDoMes([base({ fim: '2026-04-01' })], [], '2026-04-01', hoje).map((r) => r.id)).toEqual(['r1'])
  })
  it('pulado também sai da lista', () => {
    const resolvidos: MesResolvido[] = [{ recorrente_id: 'r1', mes: '2026-04-01', status: 'pulada', despesa_id: null, valor_centavos: null }]
    expect(pendentesDoMes([base()], resolvidos, '2026-04-01', hoje)).toEqual([])
  })
})

describe('ultimoValorConfirmado', () => {
  it('devolve o valor do mês confirmado mais recente', () => {
    const r: MesResolvido[] = [
      { recorrente_id: 'r1', mes: '2026-01-01', status: 'confirmada', despesa_id: 'a', valor_centavos: 15000 },
      { recorrente_id: 'r1', mes: '2026-03-01', status: 'confirmada', despesa_id: 'b', valor_centavos: 17250 },
      { recorrente_id: 'r1', mes: '2026-04-01', status: 'pulada', despesa_id: null, valor_centavos: null },
    ]
    expect(ultimoValorConfirmado(r, 'r1')).toBe(17250)
    expect(ultimoValorConfirmado(r, 'outra')).toBeNull()
  })
})

describe('payloadDeOcorrencia: data ajustada', () => {
  it('recusa uma data fora do mês que está sendo confirmado', async () => {
    const { payloadDeOcorrencia } = await import('./recorrentes')
    const r = payloadDeOcorrencia(base(), '2026-03-01', 4590, 'eu', { formas: [], contas: [] }, '2026-04-15')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toContain('mês que está sendo confirmado')
  })
})

describe('valorDoMes (ajuste do mês sem confirmar)', () => {
  const fixa = { id: 'luz', nome: 'Energia', tipo: 'fixo', valor_centavos: 25000, ativo: true } as unknown as Recorrente
  const variavel = { id: 'gas', nome: 'Gás', tipo: 'variavel', valor_centavos: 9000, ativo: true } as unknown as Recorrente

  it('sem ajuste, fixa vale o cadastro e variável vale o último confirmado', () => {
    expect(valorDoMes(fixa, '2027-01-01', [], [])).toBe(25000)
    const confirmado = [{ recorrente_id: 'gas', mes: '2026-11-01', status: 'confirmada', despesa_id: 'x', valor_centavos: 11000 }] as unknown as MesResolvido[]
    expect(valorDoMes(variavel, '2027-01-01', [], confirmado)).toBe(11000)
  })

  it('o ajuste do mês vale só para aquele mês', () => {
    const ajustes = [{ recorrente_id: 'luz', mes: '2027-01-01', valor_centavos: 31000 }]
    expect(valorDoMes(fixa, '2027-01-01', ajustes, [])).toBe(31000)
    expect(valorDoMes(fixa, '2027-02-01', ajustes, [])).toBe(25000)
  })
})
