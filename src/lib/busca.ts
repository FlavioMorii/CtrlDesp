// Busca por termos em texto livre: ignora maiúsculas, acentos e espaços extras.

/** Minúsculas, sem acentos, com espaços normalizados. */
export function normalizarTexto(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** True se o texto contém TODOS os termos digitados (em qualquer ordem). Busca vazia casa tudo. */
export function contemTermos(texto: string | null | undefined, busca: string): boolean {
  const termos = normalizarTexto(busca).split(' ').filter(Boolean)
  if (termos.length === 0) return true
  const alvo = normalizarTexto(texto)
  return termos.every((t) => alvo.includes(t))
}
