import { useState, type FormEvent } from 'react'
import ExcluirCadastro, { AvisoUsoCadastros, useUsoCadastros } from '../components/ExcluirCadastro'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import { useOnline } from '../lib/online'
import { mensagemErro, supabase } from '../lib/supabase'
import type { Responsavel, TipoResponsavel } from '../lib/tipos'
import { useEdicaoNaoSalva } from '../lib/alteracoes'

interface Edicao {
  id: string | null
  nome: string
  tipo: TipoResponsavel
  ativo: boolean
}

export default function Responsaveis() {
  const cad = useCadastros()
  const online = useOnline()
  const [ed, setEd] = useState<Edicao | null>(null)
  useEdicaoNaoSalva(ed, (ed as { id?: string | null } | null)?.id ?? 'novo')
  const [erro, setErro] = useState<string | null>(null)
  const { uso, carregado, erro: erroUso } = useUsoCadastros()

  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (!ed) return
    setErro(null)
    if (!ed.nome.trim()) return setErro('Informe o nome.')
    const dados = { nome: ed.nome.trim(), tipo: ed.tipo, ativo: ed.ativo }
    const { error } = ed.id ? await supabase.from('responsaveis').update(dados).eq('id', ed.id) : await supabase.from('responsaveis').insert(dados)
    if (error) return setErro(mensagemErro(error))
    await atualizarCadastros()
    setEd(null)
  }

  async function definirPadrao(id: string) {
    if (!cad.perfil) return
    setErro(null)
    const { error } = await supabase.from('perfis').update({ responsavel_padrao_id: id }).eq('id', cad.perfil.id)
    if (error) return setErro(mensagemErro(error))
    await atualizarCadastros()
  }

  const set = (p: Partial<Edicao>) => setEd((x) => (x ? { ...x, ...p } : x))
  const editar = (r: Responsavel) => { setErro(null); setEd({ id: r.id, nome: r.nome, tipo: r.tipo, ativo: r.ativo }) }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Responsáveis</h2>
        <button className="btn-primario py-1" disabled={!online} onClick={() => { setErro(null); setEd({ id: null, nome: '', tipo: 'terceiro', ativo: true }) }}>+ Novo</button>
      </div>
      <p className="text-sm text-slate-500">
        Indicam <strong>de quem é</strong> o gasto. "Família" entra em "Meus gastos"; "Terceiro" vai para "A receber".
      </p>
      {!online && <p className="text-sm text-slate-500">Alterar cadastros exige conexão.</p>}
      <AvisoUsoCadastros erro={erroUso} />

      <div className="cartao">
        <label className="rotulo">Meu responsável padrão</label>
        <select className="campo" disabled={!online} value={cad.perfil?.responsavel_padrao_id ?? ''} onChange={(e) => definirPadrao(e.target.value)}>
          <option value="" disabled>Escolha…</option>
          {cad.responsaveis.filter((r) => r.ativo).map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
        </select>
      </div>

      {ed && (
        <form onSubmit={salvar} className="cartao space-y-3">
          <div>
            <label className="rotulo">Nome</label>
            <input className="campo" autoFocus value={ed.nome} onChange={(e) => set({ nome: e.target.value })} placeholder='Ex.: "João (irmão)"' />
          </div>
          <div className="flex gap-2">
            {(['familia', 'terceiro'] as const).map((t) => (
              <button key={t} type="button" className={`chip ${ed.tipo === t ? 'chip-on' : 'chip-off'}`} onClick={() => set({ tipo: t })}>
                {t === 'familia' ? 'Família' : 'Terceiro'}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ed.ativo} onChange={(e) => set({ ativo: e.target.checked })} /> Ativo
          </label>
          {erro && <p className="text-sm text-red-700">{erro}</p>}
          <div className="flex gap-2">
            <button className="btn-primario flex-1">Salvar</button>
            <button type="button" className="btn-secundario" onClick={() => setEd(null)}>Cancelar</button>
          </div>
          {ed.id && (
            <div className="border-t border-slate-100 pt-3">
              {ed.id === cad.perfil?.responsavel_padrao_id ? (
                <span className="text-xs text-slate-500">É o seu responsável padrão: escolha outro antes de excluir.</span>
              ) : (
                <ExcluirCadastro tipo="responsavel" id={ed.id} nome={ed.nome} usos={uso('responsavel', ed.id)} carregado={carregado} onExcluido={() => setEd(null)} />
              )}
            </div>
          )}
        </form>
      )}
      {!ed && erro && <p className="text-sm text-red-700">{erro}</p>}

      <div className="cartao divide-y divide-slate-100 p-0">
        {cad.responsaveis.map((r) => (
          <button key={r.id} disabled={!online} onClick={() => editar(r)} className={`flex w-full items-center justify-between px-3 py-3 text-left hover:bg-slate-50 ${r.ativo ? '' : 'opacity-50'}`}>
            <span>
              <span className="font-medium">{r.nome}</span>
              {r.id === cad.perfil?.responsavel_padrao_id && <span className="ml-2 rounded bg-marca-100 px-1.5 text-xs text-marca-800">padrão</span>}
              {!r.ativo && ' (inativo)'}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${r.tipo === 'familia' ? 'bg-slate-100 text-slate-700' : 'bg-sky-100 text-sky-800'}`}>
              {r.tipo === 'familia' ? 'família' : 'terceiro'}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
