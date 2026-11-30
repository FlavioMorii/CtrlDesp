// Lançamentos incompletos ("pendentes"): guardados para completar depois. Não são despesas.
import { useQuery } from '@tanstack/react-query'
import { formVazio, type FormDespesa } from './despesa'
import type { DataISO } from './parcelas'
import { supabase } from './supabase'
import { novoUUID } from './uuid'

/** O que de um lançamento pode ficar em branco enquanto está pendente. */
export interface DadosPendente {
  data: DataISO
  valorTexto: string
  formaId: string | null
  contaId: string | null
  grupoId: string | null
  subgrupoId: string | null
  qtdParcelas: number
  loja: string
  descricao: string
  eventoId: string | null
}

export interface Pendente {
  id: string
  dados: DadosPendente
  criado_em: string
}

export function dadosDePendente(form: FormDespesa): DadosPendente {
  return {
    data: form.data,
    valorTexto: form.valorTexto,
    formaId: form.formaId,
    contaId: form.contaId,
    grupoId: form.grupoId,
    subgrupoId: form.subgrupoId,
    qtdParcelas: form.qtdParcelas,
    loja: form.loja,
    descricao: form.descricao,
    eventoId: form.eventoId ?? null,
  }
}

/** Formulário para completar um pendente (com um id novo, pronto para virar despesa). */
export function formDePendente(p: Pendente, responsavelPadraoId: string | null): FormDespesa {
  const d = p.dados
  return {
    ...formVazio(novoUUID(), d.formaId, d.contaId, responsavelPadraoId),
    data: d.data,
    valorTexto: d.valorTexto,
    grupoId: d.grupoId,
    subgrupoId: d.subgrupoId,
    qtdParcelas: d.qtdParcelas,
    loja: d.loja,
    descricao: d.descricao,
    eventoId: d.eventoId,
  }
}

export function usePendentes() {
  return useQuery({
    queryKey: ['pendentes'],
    queryFn: async (): Promise<Pendente[]> => {
      const { data, error } = await supabase.from('lancamentos_pendentes').select('id, dados, criado_em').order('criado_em', { ascending: false })
      if (error) throw error
      return (data ?? []) as Pendente[]
    },
  })
}

export async function guardarPendente(dados: DadosPendente): Promise<void> {
  const { error } = await supabase.from('lancamentos_pendentes').insert({ dados })
  if (error) throw error
}

export async function excluirPendente(id: string): Promise<void> {
  const { error } = await supabase.from('lancamentos_pendentes').delete().eq('id', id)
  if (error) throw error
}
