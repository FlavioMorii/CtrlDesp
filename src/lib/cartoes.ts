// Finais de cartão: o principal (ultimos_digitos) e os extras (cartão reemitido, cartão virtual de uma compra).
import { supabase } from './supabase'

interface ComFinais {
  id: string
  ultimos_digitos?: string | null
  finais_extras?: string[] | null
}

/** Todos os finais que identificam a conta (o principal primeiro). */
export function finaisDaConta(c: ComFinais): string[] {
  return [c.ultimos_digitos ?? '', ...(c.finais_extras ?? [])].filter((f) => /^\d{4}$/.test(f))
}

/** Conta (cartão) identificada pelo final: o principal ou um dos extras. O principal tem preferência. */
export function contaDoFinal<T extends ComFinais>(contas: T[], final: string | null | undefined): T | undefined {
  if (!final) return undefined
  return contas.find((c) => c.ultimos_digitos === final) ?? contas.find((c) => (c.finais_extras ?? []).includes(final))
}

/** Converte o texto digitado ("1234, 5678") na lista de finais. Null se algum não tiver 4 dígitos. */
export function lerFinaisExtras(texto: string): string[] | null {
  const partes = texto.split(/[\s,;/]+/).filter(Boolean)
  if (partes.some((p) => !/^\d{4}$/.test(p))) return null
  return [...new Set(partes)]
}

/** Associa um final a um cartão (vale para a conferência de fatura e para as mensagens). */
export async function associarFinal(conta: ComFinais, final: string): Promise<void> {
  const extras = [...new Set([...(conta.finais_extras ?? []), final])].filter((f) => f !== conta.ultimos_digitos)
  const { error } = await supabase.from('contas').update({ finais_extras: extras }).eq('id', conta.id)
  if (error) throw error
}
