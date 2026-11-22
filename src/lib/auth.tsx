import type { Session } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from './supabase'

interface Estado {
  sessao: Session | null
  carregando: boolean
}

const Ctx = createContext<Estado>({ sessao: null, carregando: true })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Estado>({ sessao: null, carregando: true })

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setEstado({ sessao: data.session, carregando: false }))
    const { data } = supabase.auth.onAuthStateChange((_evento, sessao) => setEstado({ sessao, carregando: false }))
    return () => data.subscription.unsubscribe()
  }, [])

  return <Ctx.Provider value={estado}>{children}</Ctx.Provider>
}

export function useAuth() {
  return useContext(Ctx)
}
