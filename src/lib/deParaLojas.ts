// De-para de lojas: o nome como vem do banco (extrato do cartão, mensagem) → o nome usado nos lançamentos.
// É aprendido ao vincular uma linha do extrato a um lançamento e ao lançar a partir de uma sugestão com a loja alterada.
import { useQuery } from '@tanstack/react-query'
import { normalizarTexto } from './busca'
import { supabase } from './supabase'

/** Chave do de-para: minúsculas, sem acentos, só letras e números ("MERCADOLIVRE*3PROD" → "mercadolivre3prod"). */
export function chaveLoja(texto: string | null | undefined): string {
  return normalizarTexto(texto).replace(/[^a-z0-9]/g, '')
}

/** chave → loja usada nos lançamentos. */
export type DePara = Map<string, string>

/** Loja do de-para para o texto do banco; null se não houver. */
export function lojaDoDePara(dp: DePara | undefined, origem: string | null | undefined): string | null {
  const chave = chaveLoja(origem)
  return (chave && dp?.get(chave)) || null
}

/** Deve aprender? Só quando os dois nomes existem e são de fato diferentes. */
export function deveAprender(origem: string | null | undefined, loja: string | null | undefined): boolean {
  return !!chaveLoja(origem) && !!(loja ?? '').trim() && chaveLoja(origem) !== chaveLoja(loja)
}

export async function buscarDePara(): Promise<DePara> {
  const { data, error } = await supabase.from('de_para_lojas').select('chave, loja').limit(5000)
  if (error) throw error
  return new Map((data ?? []).map((r: { chave: string; loja: string }) => [r.chave, r.loja]))
}

export function useDePara() {
  return useQuery({ queryKey: ['de-para-lojas'], queryFn: buscarDePara, staleTime: 5 * 60_000, retry: 0 })
}

/** Grava (ou substitui) o de-para do texto do banco para a loja. */
export async function aprenderLoja(origem: string, loja: string): Promise<void> {
  const chave = chaveLoja(origem)
  if (!chave || !loja.trim()) return
  const { error } = await supabase
    .from('de_para_lojas')
    .upsert({ chave, origem: origem.trim(), loja: loja.trim(), atualizado_em: new Date().toISOString() }, { onConflict: 'familia_id,chave' })
  if (error) throw error
}
