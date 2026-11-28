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

/** Lançamento: mostrar siglas em vez de nomes nos botões de forma, conta e grupo. */
export function exibirSiglas(): boolean {
  return ler('exibir_siglas') === '1'
}
export function definirExibirSiglas(v: boolean) {
  gravar('exibir_siglas', v ? '1' : '0')
}

/** Listagem do mês: ocultar recorrências cuja data ainda não chegou (ex.: cobranças de fim de mês). */
export function ocultarNaoVencidas(): boolean {
  return ler('recorrentes_ocultar_nao_vencidas') === '1'
}
export function definirOcultarNaoVencidas(v: boolean) {
  gravar('recorrentes_ocultar_nao_vencidas', v ? '1' : '0')
}

/** Em "Meus gastos": ocultar os gastos de terceiros da listagem. */
export function ocultarTerceiros(): boolean {
  return ler('ocultar_terceiros') === '1'
}
export function definirOcultarTerceiros(v: boolean) {
  gravar('ocultar_terceiros', v ? '1' : '0')
}
