import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useConfirmacao } from './Confirmar'
import { useCadastros } from '../lib/cadastros'
import { formatarBRL, parseBRL } from '../lib/dinheiro'
import { formatarData } from '../lib/parcelas'
import { excluirPendente, usePendentes, type Pendente } from '../lib/pendentes'
import { mensagemErro } from '../lib/supabase'
import { useState } from 'react'

/** Lista de lançamentos pendentes (incompletos), em destaque no topo da listagem de despesas. */
export default function PendentesLista() {
  const q = usePendentes()
  const cad = useCadastros()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { confirmar, dialogo } = useConfirmacao()
  const [erro, setErro] = useState<string | null>(null)
  const lista = q.data ?? []
  if (lista.length === 0 && !q.error) return null

  const faltando = (p: Pendente) => {
    const d = p.dados
    const falta: string[] = []
    if (!parseBRL(d.valorTexto)) falta.push('valor')
    if (!d.formaId) falta.push('forma')
    if (!d.grupoId) falta.push('grupo')
    if (!d.subgrupoId) falta.push('subgrupo')
    return falta
  }

  async function excluir(p: Pendente) {
    if (!(await confirmar(`Excluir este lançamento pendente${p.dados.loja ? ` (${p.dados.loja})` : ''}?`))) return
    setErro(null)
    try {
      await excluirPendente(p.id)
      await qc.invalidateQueries({ queryKey: ['pendentes'] })
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  return (
    <section className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-3">
      {dialogo}
      <h3 className="text-sm font-semibold text-amber-900">Lançamentos pendentes ({lista.length})</h3>
      <p className="text-xs text-amber-900">Compras com dados faltando. Complete quando tiver as informações.</p>
      {q.error && <p className="text-sm text-red-700">{mensagemErro(q.error)}</p>}
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      <ul className="divide-y divide-amber-200">
        {lista.map((p) => {
          const valor = parseBRL(p.dados.valorTexto)
          const falta = faltando(p)
          return (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.dados.loja || p.dados.descricao || 'Sem descrição'}</span>
                <span className="block text-xs text-amber-900">
                  {formatarData(p.dados.data)} · {valor ? formatarBRL(valor) : 'sem valor'}
                  {falta.length > 0 && <> · falta: {falta.join(', ')}</>}
                  {p.dados.formaId && cad.formas.find((f) => f.id === p.dados.formaId) && <> · {cad.formas.find((f) => f.id === p.dados.formaId)?.nome}</>}
                </span>
              </span>
              <span className="flex gap-1">
                <button className="btn-primario py-1 text-xs" onClick={() => navigate('/', { state: { pendente: p } })}>Completar</button>
                <button className="btn-perigo py-1 text-xs" onClick={() => excluir(p)}>Excluir</button>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
