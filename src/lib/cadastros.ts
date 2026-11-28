import { useLiveQuery } from 'dexie-react-hooks'
import { db, gravarMeta } from './localdb'
import { supabase } from './supabase'
import { ordenarFormas, type Conta, type Evento, type FormaPagamento, type Grupo, type Perfil, type Responsavel, type Subgrupo } from './tipos'

/** Baixa os cadastros do Supabase e grava no cache local (IndexedDB). */
export async function atualizarCadastros(): Promise<void> {
  const { data: sessao } = await supabase.auth.getSession()
  const uid = sessao.session?.user.id
  if (!uid) throw new Error('Sessão expirada. Entre novamente.')

  const [perfil, formas, contas, grupos, subgrupos, responsaveis, eventos, lojas] = await Promise.all([
    supabase.from('perfis').select('*').eq('id', uid).maybeSingle(),
    supabase.from('formas_pagamento').select('*'),
    supabase.from('contas').select('*').order('nome'),
    supabase.from('grupos').select('*').order('nome'),
    supabase.from('subgrupos').select('*').order('nome'),
    supabase.from('responsaveis').select('*').order('nome'),
    supabase.from('eventos').select('*').order('nome'),
    supabase.rpc('lojas_usadas'),
  ])
  for (const r of [perfil, formas, contas, grupos, subgrupos, responsaveis, eventos]) if (r.error) throw r.error
  if (!perfil.data) throw new Error('Seu usuário não está vinculado a uma família. Rode o seed no Supabase.')

  const perfis = await supabase.from('perfis').select('id, nome')

  await db.transaction('rw', [db.formas, db.contas, db.grupos, db.subgrupos, db.responsaveis, db.eventos, db.meta], async () => {
    await Promise.all([db.formas.clear(), db.contas.clear(), db.grupos.clear(), db.subgrupos.clear(), db.responsaveis.clear(), db.eventos.clear()])
    await db.formas.bulkPut(formas.data as FormaPagamento[])
    await db.contas.bulkPut(contas.data as Conta[])
    await db.grupos.bulkPut(grupos.data as Grupo[])
    await db.subgrupos.bulkPut(subgrupos.data as Subgrupo[])
    await db.responsaveis.bulkPut(responsaveis.data as Responsavel[])
    await db.eventos.bulkPut(eventos.data as Evento[])
    await gravarMeta('perfil', perfil.data as Perfil)
    if (!perfis.error) await gravarMeta('perfis', perfis.data)
    if (!lojas.error) await gravarMeta('lojas', (lojas.data as string[]) ?? [])
    await gravarMeta('cadastros_em', new Date().toISOString())
  })
}

/** Acrescenta uma loja ao autocomplete local (sem esperar o servidor). */
export async function lembrarLoja(loja: string | null) {
  const l = loja?.trim()
  if (!l) return
  const atual = ((await db.meta.get('lojas'))?.valor as string[] | undefined) ?? []
  if (!atual.includes(l)) await gravarMeta('lojas', [l, ...atual])
}

export interface Cadastros {
  carregado: boolean
  perfil: Perfil | null
  perfis: { id: string; nome: string }[]
  /** Ordenadas por `ordem`. */
  formas: FormaPagamento[]
  contas: Conta[]
  grupos: Grupo[]
  subgrupos: Subgrupo[]
  responsaveis: Responsavel[]
  /** Eventos cadastrados (ex.: viagens), para escolher no lançamento. */
  eventos: Evento[]
  lojas: string[]
}

const VAZIO: Cadastros = {
  carregado: false, perfil: null, perfis: [], formas: [], contas: [], grupos: [], subgrupos: [], responsaveis: [], eventos: [], lojas: [],
}

const porNome = <T extends { nome: string }>(a: T, b: T) => a.nome.localeCompare(b.nome, 'pt-BR')

/** "Outros" fica sempre por último entre grupos/subgrupos; os demais em ordem alfabética. */
const ehOutros = (x: { nome: string }) => x.nome.trim().toLowerCase() === 'outros'
const porNomeOutrosNoFim = <T extends { nome: string }>(a: T, b: T) => Number(ehOutros(a)) - Number(ehOutros(b)) || porNome(a, b)

/** Cadastros a partir do cache local; atualiza sozinho quando o cache muda. */
export function useCadastros(): Cadastros {
  return (
    useLiveQuery(async () => {
      const [formas, contas, grupos, subgrupos, responsaveis, eventos, metas] = await Promise.all([
        db.formas.toArray(),
        db.contas.toArray(),
        db.grupos.toArray(),
        db.subgrupos.toArray(),
        db.responsaveis.toArray(),
        db.eventos.toArray(),
        db.meta.bulkGet(['perfil', 'perfis', 'lojas']),
      ])
      return {
        carregado: true,
        perfil: (metas[0]?.valor as Perfil) ?? null,
        perfis: (metas[1]?.valor as { id: string; nome: string }[]) ?? [],
        lojas: (metas[2]?.valor as string[]) ?? [],
        formas: ordenarFormas(formas),
        contas: contas.sort(porNome),
        grupos: grupos.sort(porNomeOutrosNoFim),
        subgrupos: subgrupos.sort(porNomeOutrosNoFim),
        responsaveis: responsaveis.sort(porNome),
        eventos: eventos.sort(porNome),
      }
    }) ?? VAZIO
  )
}

// ---------------------------------------------------------------------------
// Exclusão de cadastros (só se nunca usados em lançamentos; o banco confere)
// ---------------------------------------------------------------------------

export type TipoCadastro = 'forma' | 'conta' | 'grupo' | 'subgrupo' | 'responsavel'

/** Mapa "tipo:id" → quantidade de lançamentos que usam o cadastro. */
export async function buscarUsoCadastros(): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('uso_cadastros')
  if (error) throw error
  return new Map((data as { tipo: string; id: string; qtd: number }[]).map((u) => [`${u.tipo}:${u.id}`, Number(u.qtd)]))
}

export async function excluirCadastro(tipo: TipoCadastro, id: string): Promise<void> {
  const { error } = await supabase.rpc('excluir_cadastro', { p_tipo: tipo, p_id: id })
  if (error) throw error
  await atualizarCadastros()
}
