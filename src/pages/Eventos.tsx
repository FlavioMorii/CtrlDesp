import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useConfirmacao } from '../components/Confirmar'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import { useOnline } from '../lib/online'
import { mensagemErro, supabase } from '../lib/supabase'
import { useAlteracoesNaoSalvas } from '../lib/alteracoes'

/** Eventos para agrupar lançamentos (ex.: "Viagem Floripa", "Pedágios da viagem"). */
export default function Eventos() {
  const cad = useCadastros()
  const online = useOnline()
  const qc = useQueryClient()
  const { confirmar, dialogo } = useConfirmacao()
  const [nome, setNome] = useState('')
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // Nome digitado (novo evento) ou alterado (renomear) e não salvo.
  const nomeOriginal = editandoId ? (cad.eventos.find((e) => e.id === editandoId)?.nome ?? '') : ''
  useAlteracoesNaoSalvas(nome.trim() !== nomeOriginal.trim())

  // Quantos lançamentos usam cada evento (define se pode ser excluído).
  const uso = useQuery({
    queryKey: ['eventos-uso'],
    queryFn: async () => {
      const { data, error } = await supabase.from('despesas').select('evento_id').not('evento_id', 'is', null)
      if (error) throw error
      const m = new Map<string, number>()
      for (const r of data ?? []) m.set(r.evento_id as string, (m.get(r.evento_id as string) ?? 0) + 1)
      return m
    },
  })
  const usos = (id: string) => uso.data?.get(id) ?? 0

  async function executar(acao: () => PromiseLike<{ error: unknown }>, ok: string): Promise<boolean> {
    setErro(null)
    setOcupado(true)
    try {
      const { error } = await acao()
      if (error) throw error
      await atualizarCadastros()
      await qc.invalidateQueries({ queryKey: ['eventos-uso'] })
      setAviso(ok)
      return true
    } catch (e) {
      setErro(mensagemErro(e))
      return false
    } finally {
      setOcupado(false)
    }
  }
  const [aviso, setAviso] = useState<string | null>(null)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    const n = nome.trim()
    if (!n) return setErro('Informe o nome do evento.')
    const ok = await executar(
      () => (editandoId ? supabase.from('eventos').update({ nome: n }).eq('id', editandoId) : supabase.from('eventos').insert({ nome: n })),
      editandoId ? 'Evento alterado.' : 'Evento criado.',
    )
    if (ok) {
      setNome('')
      setEditandoId(null)
    }
  }

  async function excluir(id: string, n: string) {
    if (usos(id) > 0) return setErro(`"${n}" já foi usado em ${usos(id)} lançamento(s). Você pode desativá-lo.`)
    if (!(await confirmar(`Excluir o evento "${n}"?`))) return
    await executar(() => supabase.from('eventos').delete().eq('id', id), 'Evento excluído.')
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {dialogo}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Eventos</h2>
      </div>
      <p className="text-sm text-slate-600">
        Um evento agrupa lançamentos de uma viagem ou de uma situação, como pedágios e estacionamentos. Você escolhe o evento em cada lançamento.
      </p>

      <form onSubmit={salvar} className="cartao flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <label className="rotulo" htmlFor="evento-nome">{editandoId ? 'Renomear evento' : 'Novo evento'}</label>
          <input id="evento-nome" className="campo" placeholder="Ex.: Viagem Floripa" value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <button className="btn-primario py-2" disabled={!online || ocupado}>{editandoId ? 'Salvar' : 'Adicionar'}</button>
        {editandoId && <button type="button" className="btn-secundario py-2" onClick={() => { setEditandoId(null); setNome('') }}>Cancelar</button>}
      </form>

      {erro && <p className="text-sm text-red-700">{erro}</p>}
      {aviso && !erro && <p className="text-sm text-emerald-700">{aviso}</p>}
      {!online && <p className="text-sm text-slate-500">Alterar cadastros exige conexão.</p>}

      {cad.eventos.length === 0 && <p className="text-center text-sm text-slate-500">Nenhum evento cadastrado.</p>}
      <ul className="cartao divide-y divide-slate-100 p-0">
        {cad.eventos.map((e) => (
          <li key={e.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm ${e.ativo ? '' : 'opacity-60'}`}>
            <span>
              {e.nome}
              {!e.ativo && <span className="ml-1 text-xs text-slate-500">(inativo)</span>}
              <span className="ml-2 text-xs text-slate-500">{usos(e.id)} lançamento(s)</span>
            </span>
            <span className="flex gap-1">
              <button className="rounded px-2 py-1 text-marca-700 hover:bg-marca-50" disabled={!online || ocupado} onClick={() => { setEditandoId(e.id); setNome(e.nome) }}>Renomear</button>
              <button className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100" disabled={!online || ocupado} onClick={() => executar(() => supabase.from('eventos').update({ ativo: !e.ativo }).eq('id', e.id), e.ativo ? 'Evento desativado.' : 'Evento reativado.')}>
                {e.ativo ? 'Desativar' : 'Reativar'}
              </button>
              <button className="rounded px-2 py-1 text-red-700 hover:bg-red-50" disabled={!online || ocupado} onClick={() => excluir(e.id, e.nome)}>Excluir</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
