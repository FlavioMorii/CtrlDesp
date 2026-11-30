import { describe, expect, it } from 'vitest'
import { dadosDePendente, formDePendente, type Pendente } from './pendentes'
import { formVazio } from './despesa'

describe('lançamento pendente', () => {
  it('guarda o que foi preenchido e reabre com os mesmos dados', () => {
    const form = { ...formVazio('x', 'forma-1', null, 'eu'), data: '2026-11-20', valorTexto: '45,90', loja: 'PADARIA', descricao: 'pão', grupoId: null, subgrupoId: null }
    const dados = dadosDePendente(form)
    const p: Pendente = { id: 'p1', dados, criado_em: '2026-11-20T10:00:00Z' }
    const volta = formDePendente(p, 'eu')
    expect(volta.valorTexto).toBe('45,90')
    expect(volta.loja).toBe('PADARIA')
    expect(volta.formaId).toBe('forma-1')
    expect(volta.grupoId).toBeNull()
    expect(volta.id).not.toBe('x')
  })
  it('aceita campos em branco (sem grupo, forma ou valor)', () => {
    const form = { ...formVazio('y', null, null, 'eu'), valorTexto: '', loja: '' }
    const dados = dadosDePendente(form)
    expect(dados.formaId).toBeNull()
    expect(dados.valorTexto).toBe('')
  })
})
