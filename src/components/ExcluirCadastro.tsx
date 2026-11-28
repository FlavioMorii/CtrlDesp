import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useConfirmacao } from './Confirmar'
import { buscarUsoCadastros, excluirCadastro, type TipoCadastro } from '../lib/cadastros'
import { useOnline } from '../lib/online'
import { mensagemErro } from '../lib/supabase'

/** Quantos lançamentos usam cada cadastro (para mostrar "Excluir" só quando possível). */
export function useUsoCadastros() {
  const online = useOnline()
  const q = useQuery({ queryKey: ['uso-cadastros'], queryFn: buscarUsoCadastros, enabled: online, staleTime: 0, retry: 1 })
  return {
    // Se a verificação prévia falhar, o botão continua disponível: o banco confere de novo ao excluir.
    carregado: q.isSuccess || q.isError,
    erro: q.error ? mensagemErro(q.error) : null,
    uso: (tipo: TipoCadastro, id: string) => q.data?.get(`${tipo}:${id}`) ?? 0,
  }
}

/** Aviso exibido quando não foi possível consultar o uso dos cadastros. */
export function AvisoUsoCadastros({ erro }: { erro: string | null }) {
  if (!erro) return null
  return (
    <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
      Não foi possível verificar quais cadastros já foram usados ({erro}). A exclusão continua disponível e o banco confere antes de excluir.
    </p>
  )
}

interface Props {
  tipo: TipoCadastro
  id: string
  nome: string
  /** Texto extra da confirmação (ex.: "As contas desta forma também serão excluídas."). */
  detalhe?: string
  /** Lançamentos que usam o item (de useUsoCadastros). */
  usos: number
  carregado: boolean
  onExcluido?: () => void
  className?: string
}

/**
 * Botão "Excluir" para cadastros. Se o item já foi usado em lançamentos, mostra o motivo
 * e não permite excluir (apenas desativar). O banco faz a verificação final.
 */
export default function ExcluirCadastro({ tipo, id, nome, detalhe, usos, carregado, onExcluido, className = '' }: Props) {
  const online = useOnline()
  const qc = useQueryClient()
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const { confirmar, dialogo } = useConfirmacao()

  if (carregado && usos > 0) {
    return (
      <span className={`text-xs text-slate-500 ${className}`} title="Itens já usados em lançamentos não podem ser excluídos.">
        Usado em {usos} lançamento{usos > 1 ? 's' : ''}: só pode ser desativado.
      </span>
    )
  }

  async function excluir() {
    if (!(await confirmar(`Excluir "${nome}" definitivamente?${detalhe ? `\n\n${detalhe}` : ''}`))) return
    setErro(null)
    setOcupado(true)
    try {
      await excluirCadastro(tipo, id)
      await qc.invalidateQueries({ queryKey: ['uso-cadastros'] })
      onExcluido?.()
    } catch (e) {
      setErro(mensagemErro(e))
      await qc.invalidateQueries({ queryKey: ['uso-cadastros'] })
    } finally {
      setOcupado(false)
    }
  }

  return (
    <span className={`inline-flex flex-col ${className}`}>
      {dialogo}
      <button type="button" className="btn-perigo py-1 text-sm" disabled={!online || ocupado || !carregado} onClick={excluir}>
        {ocupado ? 'Excluindo…' : 'Excluir'}
      </button>
      {erro && <span className="mt-1 max-w-xs text-xs text-red-700">{erro}</span>}
    </span>
  )
}
