import Dexie, { type Table } from 'dexie'
import type { Conta, Evento, FormaPagamento, Grupo, PayloadDespesa, Perfil, Responsavel, Subgrupo } from './tipos'

export type StatusFila = 'pendente' | 'enviando' | 'erro'

export interface ItemFila {
  /** Mesmo UUID da despesa. */
  id: string
  payload: PayloadDespesa
  status: StatusFila
  erro?: string
  criadoEm: string
  atualizadoEm: string
}

export interface Meta {
  chave: string
  valor: unknown
}

class BancoLocal extends Dexie {
  formas!: Table<FormaPagamento, string>
  contas!: Table<Conta, string>
  grupos!: Table<Grupo, string>
  subgrupos!: Table<Subgrupo, string>
  responsaveis!: Table<Responsavel, string>
  meta!: Table<Meta, string>
  fila!: Table<ItemFila, string>
  eventos!: Table<Evento, string>

  constructor() {
    super('ControleDespesas')
    this.version(1).stores({
      contas: 'id',
      grupos: 'id',
      subgrupos: 'id, grupo_id',
      responsaveis: 'id',
      meta: 'chave',
      fila: 'id, status, criadoEm',
    })
    // v2: formas de pagamento cadastráveis; contas filhas da forma.
    this.version(2)
      .stores({ formas: 'id', contas: 'id, forma_pagamento_id' })
      .upgrade(async (tx) => {
        await tx.table('contas').clear() // formato antigo; recarregado do servidor
        // Lançamentos ainda não enviados no formato antigo (forma em texto) não são mais aceitos pelo servidor.
        await tx.table('fila').toCollection().modify((item: ItemFila) => {
          if (!(item.payload as Partial<PayloadDespesa>).forma_pagamento_id) {
            item.status = 'erro'
            item.erro = 'Lançamento feito antes da mudança das formas de pagamento. Toque em Editar, escolha a forma e a conta e reenvie.'
          }
        })
      })
  }
}

export const db = new BancoLocal()
// v3: eventos (lançamentos podem ter um evento).
db.version(3).stores({ eventos: 'id' })

export async function lerMeta<T>(chave: string): Promise<T | undefined> {
  return (await db.meta.get(chave))?.valor as T | undefined
}

export async function gravarMeta(chave: string, valor: unknown) {
  await db.meta.put({ chave, valor })
}

export async function perfilLocal(): Promise<Perfil | undefined> {
  return lerMeta<Perfil>('perfil')
}

/** Apaga cache de cadastros e perfil (usado ao sair). A fila é mantida se o chamador quiser. */
export async function limparCache(incluirFila: boolean) {
  await db.transaction('rw', [db.formas, db.contas, db.grupos, db.subgrupos, db.responsaveis, db.eventos, db.meta, db.fila], async () => {
    await Promise.all([db.formas.clear(), db.contas.clear(), db.grupos.clear(), db.subgrupos.clear(), db.responsaveis.clear(), db.eventos.clear(), db.meta.clear()])
    if (incluirFila) await db.fila.clear()
  })
}
