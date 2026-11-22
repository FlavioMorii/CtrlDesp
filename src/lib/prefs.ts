// Preferências por aparelho (última forma e última conta por forma).
function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave)
  } catch {
    return null
  }
}
function gravar(chave: string, valor: string) {
  try {
    localStorage.setItem(chave, valor)
  } catch {
    /* sem armazenamento: ignora */
  }
}

export function ultimaForma(): string | null {
  return ler('ultima_forma_id')
}
export function ultimaConta(formaId: string): string | null {
  return ler(`ultima_conta:${formaId}`)
}
export function lembrarEscolha(formaId: string, contaId: string | null) {
  gravar('ultima_forma_id', formaId)
  if (contaId) gravar(`ultima_conta:${formaId}`, contaId)
}
