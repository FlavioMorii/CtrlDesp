// Mensagens guardadas para lançar depois (compartilhadas pela família).
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export interface MensagemGuardada {
  id: string
  texto: string
  criado_por: string
  criado_em: string
}

export function useMensagens() {
  return useQuery({
    queryKey: ['mensagens'],
    queryFn: async (): Promise<MensagemGuardada[]> => {
      const { data, error } = await supabase.from('mensagens').select('id, texto, criado_por, criado_em').order('criado_em', { ascending: false }).limit(200)
      if (error) throw error
      return (data ?? []) as MensagemGuardada[]
    },
  })
}

export async function guardarMensagem(texto: string): Promise<void> {
  const { error } = await supabase.from('mensagens').insert({ texto: texto.trim() })
  if (error) throw error
}

export async function excluirMensagem(id: string): Promise<void> {
  const { error } = await supabase.from('mensagens').delete().eq('id', id)
  if (error) throw error
}

export async function atualizarMensagem(id: string, texto: string): Promise<void> {
  const { error } = await supabase.from('mensagens').update({ texto: texto.trim() }).eq('id', id)
  if (error) throw error
}
