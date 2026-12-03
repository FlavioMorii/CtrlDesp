import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { db, limparCache } from './localdb'
import { supabase } from './supabase'

/**
 * Sai da conta neste aparelho e apaga o cache local (cadastros e fila).
 * Se houver lançamentos não enviados, pede confirmação: eles são perdidos ao sair.
 */
export async function sairDoApp(confirmar: (mensagem: string) => Promise<boolean>): Promise<void> {
  const pendentes = await db.fila.count()
  const pergunta =
    pendentes > 0
      ? `Há ${pendentes} lançamento(s) ainda não enviado(s) neste aparelho. Ao sair, eles serão perdidos. Sair mesmo assim?`
      : 'Sair do app neste aparelho?'
  if (!(await confirmar(pergunta))) return
  await supabase.auth.signOut()
  await limparCache(true)
  // Dados guardados no navegador (ex.: último arquivo da conferência de fatura) também saem do aparelho.
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('conferencia-fatura-')) localStorage.removeItem(k)
    sessionStorage.clear()
  } catch {
    /* sem armazenamento */
  }
  window.location.href = '/'
}

interface Estado {
  sessao: Session | null
  carregando: boolean
  /** true depois que o usuário abre o link de "esqueci minha senha": precisa definir a nova senha. */
  recuperando: boolean
  concluirRecuperacao: () => void
}

const Ctx = createContext<Estado>({ sessao: null, carregando: true, recuperando: false, concluirRecuperacao: () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [recuperando, setRecuperando] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((evento, novaSessao) => {
      if (evento === 'PASSWORD_RECOVERY') setRecuperando(true)
      setSessao(novaSessao)
      setCarregando(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const concluirRecuperacao = () => setRecuperando(false)

  return <Ctx.Provider value={{ sessao, carregando, recuperando, concluirRecuperacao }}>{children}</Ctx.Provider>
}

export function useAuth() {
  return useContext(Ctx)
}
