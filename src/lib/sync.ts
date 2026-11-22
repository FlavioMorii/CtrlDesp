// Fila offline: toda despesa nova é gravada primeiro no aparelho e depois enviada.
import { useLiveQuery } from 'dexie-react-hooks'
import { lembrarLoja } from './cadastros'
import { db, type ItemFila } from './localdb'
import { ehErroTransitorio, mensagemErro, supabase } from './supabase'
import type { PayloadDespesa } from './tipos'

type Ouvinte = () => void
const ouvintes = new Set<Ouvinte>()

/** Avisa quando algo foi enviado com sucesso (para recarregar listagens). */
export function aoSincronizar(cb: Ouvinte): () => void {
  ouvintes.add(cb)
  return () => ouvintes.delete(cb)
}

export interface RespostaSalvar {
  id: string
  atualizado_em: string
  resultado: 'criada' | 'atualizada' | 'ja_existia'
}

/** Chama a função do banco. Lança o erro original do Supabase em caso de falha. */
export async function enviarDespesa(payload: PayloadDespesa): Promise<RespostaSalvar> {
  const { data, error } = await supabase.rpc('salvar_despesa', { payload })
  if (error) throw error
  return data as RespostaSalvar
}

/** Grava (ou regrava) um lançamento na fila local com status "pendente". */
export async function enfileirar(payload: PayloadDespesa): Promise<void> {
  const agora = new Date().toISOString()
  const existente = await db.fila.get(payload.id)
  await db.fila.put({
    id: payload.id,
    payload,
    status: 'pendente',
    criadoEm: existente?.criadoEm ?? agora,
    atualizadoEm: agora,
  })
  await lembrarLoja(payload.loja)
}

export async function descartar(id: string) {
  await db.fila.delete(id)
}

export async function reenviar(id: string) {
  await db.fila.update(id, { status: 'pendente', erro: undefined })
  return sincronizar()
}

export interface ResultadoSync {
  enviados: number
  erros: number
  /** True se parou por falta de conexão/sessão. */
  semConexao: boolean
}

let emAndamento: Promise<ResultadoSync> | null = null

/** Envia todos os itens pendentes, em ordem de criação. Seguro para chamar várias vezes. */
export function sincronizar(): Promise<ResultadoSync> {
  if (!emAndamento) {
    emAndamento = executar().finally(() => {
      emAndamento = null
    })
  }
  return emAndamento
}

async function executar(): Promise<ResultadoSync> {
  const r: ResultadoSync = { enviados: 0, erros: 0, semConexao: false }
  // Itens que ficaram "enviando" (app fechado no meio) voltam para pendente.
  await db.fila.where('status').equals('enviando').modify({ status: 'pendente' })
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { ...r, semConexao: true }

  const itens = (await db.fila.where('status').equals('pendente').toArray()).sort((a, b) =>
    a.criadoEm.localeCompare(b.criadoEm),
  )
  for (const item of itens) {
    await db.fila.update(item.id, { status: 'enviando' })
    try {
      await enviarDespesa(item.payload)
      await db.fila.delete(item.id)
      r.enviados++
    } catch (e) {
      const err = e as { code?: string; message?: string }
      if (ehErroTransitorio(err)) {
        await db.fila.update(item.id, { status: 'pendente' })
        r.semConexao = true
        break
      }
      await db.fila.update(item.id, { status: 'erro', erro: mensagemErro(err) })
      r.erros++
    }
  }
  if (r.enviados > 0) ouvintes.forEach((cb) => cb())
  return r
}

export async function statusItem(id: string): Promise<ItemFila | undefined> {
  return db.fila.get(id)
}

/** Contadores para o topo do app. */
export function useContadorFila(): { pendentes: number; erros: number } {
  return (
    useLiveQuery(async () => {
      const todos = await db.fila.toArray()
      return {
        pendentes: todos.filter((i) => i.status !== 'erro').length,
        erros: todos.filter((i) => i.status === 'erro').length,
      }
    }) ?? { pendentes: 0, erros: 0 }
  )
}

export function useFila(): ItemFila[] {
  return useLiveQuery(() => db.fila.orderBy('criadoEm').toArray()) ?? []
}
