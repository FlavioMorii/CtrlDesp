import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseConfigurado = Boolean(url && chave)

export const supabase = createClient(url || 'http://localhost', chave || 'sem-chave', {
  // detectSessionInUrl: lê o token do link de recuperação de senha que chega no e-mail.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

/**
 * Erro "de rede" (sem conexão, servidor fora, sessão expirada): o item deve continuar pendente.
 * Erros do banco (RAISE EXCEPTION, violação de regra) têm código SQLSTATE de 5 caracteres.
 */
export function ehErroTransitorio(erro: { code?: string; message?: string } | null | undefined): boolean {
  if (!erro) return false
  const code = erro.code ?? ''
  if (/^[0-9A-Z]{5}$/.test(code) && !code.startsWith('PGRST')) {
    // 42501 = permissão negada (ex.: sessão inválida caindo como anon) → tentar de novo após login.
    return code === '42501' || code.startsWith('08') || code.startsWith('57')
  }
  if (code === 'PGRST301' || code === 'PGRST302') return true // JWT expirado/ausente
  if (code.startsWith('PGRST')) return false
  return true // sem código: falha de fetch/rede
}

export function mensagemErro(erro: unknown): string {
  if (!erro) return 'Erro desconhecido.'
  if (typeof erro === 'string') return erro
  const e = erro as { message?: string }
  const msg = e.message ?? String(erro)
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return 'Sem conexão com o servidor.'
  if (/schema cache|does not exist/i.test(msg))
    return 'O banco do Supabase está desatualizado (falta rodar uma migration). Veja o aviso no topo do app.'
  if (/jwt expired|invalid jwt|refresh token/i.test(msg)) return 'Sua sessão expirou. Saia e entre novamente.'
  if (/permission denied/i.test(msg)) return 'Sem permissão para esta operação. Verifique se todas as migrations foram aplicadas.'
  if (/sigla_check/i.test(msg)) return 'A sigla deve ter de 1 a 3 caracteres.'
  if (/duplicate key value violates unique constraint/i.test(msg)) {
    if (/subgrupos_nome_unico/.test(msg)) return 'Já existe um subgrupo com este nome neste grupo.'
    if (/grupos_nome_unico/.test(msg)) return 'Já existe um grupo com este nome.'
    if (/formas_nome_unico/.test(msg)) return 'Já existe uma forma de pagamento com este nome.'
    if (/contas_nome_unico/.test(msg)) return 'Já existe uma conta com este nome nesta forma de pagamento.'
    if (/responsaveis_nome_unico/.test(msg)) return 'Já existe um responsável com este nome.'
    if (/eventos_nome_unico/.test(msg)) return 'Já existe um evento com este nome.'
    return 'Já existe um cadastro com este nome.'
  }
  if (/contas_titular_id_fkey/i.test(msg)) return 'Este cartão é titular de cartões adicionais. Desvincule-os antes de excluir.'
  if (/violates foreign key/i.test(msg)) return 'Este item está sendo usado em outro registro e não pode ser removido.'
  return msg
}
