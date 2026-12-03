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

/** Ordem dos itens da tela Cadastros (lista de rotas). Vazia = ordem padrão. */
export function ordemCadastros(): string[] {
  try {
    const v = JSON.parse(ler('ordem_cadastros') ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
export function definirOrdemCadastros(ordem: string[]) {
  gravar('ordem_cadastros', JSON.stringify(ordem))
}

/** Aplica a ordem salva a uma lista; itens novos (fora da ordem salva) vão para o fim, na ordem padrão. */
export function ordenarPor<T>(itens: T[], ordem: string[], chave: (t: T) => string): T[] {
  const pos = new Map(ordem.map((k, i) => [k, i]))
  return [...itens]
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (pos.get(chave(a.t)) ?? ordem.length + a.i) - (pos.get(chave(b.t)) ?? ordem.length + b.i))
    .map((x) => x.t)
}
