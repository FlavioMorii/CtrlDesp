import { describe, expect, it } from 'vitest'
import { unirPartesDaCompra } from './compras'

type L = { id: string; despesa: { id: string; compra_id?: string | null } }
const linha = (id: string, compra: string | null): L => ({ id, despesa: { id, compra_id: compra } })

describe('unirPartesDaCompra', () => {
  it('une as partes da mesma compra e mantém as demais na ordem', () => {
    const grupos = [[linha('a', null)], [linha('c', 'X')], [linha('b', null)], [linha('v', 'X')]]
    const r = unirPartesDaCompra(grupos)
    expect(r.map((g) => g.map((x) => x.id))).toEqual([['a'], ['c', 'v'], ['b']])
  })

  it('parte única de uma compra continua sozinha', () => {
    const r = unirPartesDaCompra([[linha('c', 'X')], [linha('z', null)]])
    expect(r.map((g) => g.map((x) => x.id))).toEqual([['c'], ['z']])
  })
})
