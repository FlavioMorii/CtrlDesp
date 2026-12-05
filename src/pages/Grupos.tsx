import { useState, type FormEvent } from 'react'
import CampoNomeSigla from '../components/CampoNomeSigla'
import ExcluirCadastro, { AvisoUsoCadastros, useUsoCadastros } from '../components/ExcluirCadastro'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import { useOnline } from '../lib/online'
import { mensagemErro, supabase } from '../lib/supabase'
import { normalizarSigla } from '../lib/tipos'
import { useEdicaoNaoSalva } from '../lib/alteracoes'

interface EdGrupo {
  id: string | null
  nome: string
  sigla: string
  contaComoGasto: boolean
}

export default function Grupos() {
  const cad = useCadastros()
  const online = useOnline()
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const { uso, carregado, erro: erroUso } = useUsoCadastros()
  const [edGrupo, setEdGrupo] = useState<EdGrupo | null>(null)
  const [edSub, setEdSub] = useState<{ grupoId: string; id: string | null; nome: string } | null>(null)
  useEdicaoNaoSalva(edGrupo, (edGrupo as { id?: string | null } | null)?.id ?? 'novo')
  useEdicaoNaoSalva(edSub, edSub?.id ?? `novo:${edSub?.grupoId}`)

  async function executar(acao: () => PromiseLike<{ error: unknown }>): Promise<boolean> {
    setErro(null)
    const { error } = await acao()
    if (error) {
      setErro(mensagemErro(error))
      return false
    }
    await atualizarCadastros()
    return true
  }

  async function salvarGrupo(e: FormEvent) {
    e.preventDefault()
    if (!edGrupo) return
    const nome = edGrupo.nome.trim()
    if (!nome) return setErro('Informe o nome do grupo.')
    const dados = { nome, sigla: normalizarSigla(edGrupo.sigla), conta_como_gasto: edGrupo.contaComoGasto }
    const ok = await executar(() =>
      edGrupo.id ? supabase.from('grupos').update(dados).eq('id', edGrupo.id) : supabase.from('grupos').insert(dados),
    )
    if (ok) setEdGrupo(null)
  }

  const formGrupo = (ed: EdGrupo) => (
    <form onSubmit={salvarGrupo} className="space-y-3">
      <CampoNomeSigla
        rotuloNome="Nome do grupo"
        nome={ed.nome}
        sigla={ed.sigla}
        placeholderNome="Ex.: Alimentação"
        placeholderSigla="ALI"
        onNome={(nome) => setEdGrupo({ ...ed, nome })}
        onSigla={(sigla) => setEdGrupo({ ...ed, sigla })}
        autoFoco
      />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={!ed.contaComoGasto} onChange={(e) => setEdGrupo({ ...ed, contaComoGasto: !e.target.checked })} />
        <span>Não é gasto (ex.: transferências, como a recarga de uma tag). Continua na fatura, mas fica fora dos totais de gastos.</span>
      </label>
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      <div className="flex gap-2">
        <button className="btn-primario flex-1">Salvar</button>
        <button type="button" className="btn-secundario" onClick={() => setEdGrupo(null)}>Cancelar</button>
      </div>
    </form>
  )

  // Subgrupo: formulário dentro do próprio grupo, para criar ou renomear.
  function novoSub(grupo_id: string) {
    setErro(null)
    setEdSub({ grupoId: grupo_id, id: null, nome: '' })
  }
  function renomearSub(s: { id: string; grupo_id: string; nome: string }) {
    setErro(null)
    setEdSub({ grupoId: s.grupo_id, id: s.id, nome: s.nome })
  }
  async function salvarSub(e: FormEvent) {
    e.preventDefault()
    if (!edSub) return
    const nome = edSub.nome.trim()
    if (!nome) return setErro('Informe o nome do subgrupo.')
    const ok = await executar(() =>
      edSub.id
        ? supabase.from('subgrupos').update({ nome }).eq('id', edSub.id)
        : supabase.from('subgrupos').insert({ grupo_id: edSub.grupoId, nome }),
    )
    if (ok) setEdSub(null)
  }
  function alternar(tabela: 'grupos' | 'subgrupos', id: string, ativo: boolean) {
    void executar(() => supabase.from(tabela).update({ ativo: !ativo }).eq('id', id))
  }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Grupos e subgrupos</h2>
        <button className="btn-primario py-1" disabled={!online} onClick={() => { setErro(null); setEdGrupo({ id: null, nome: '', sigla: '', contaComoGasto: true }) }}>+ Grupo</button>
      </div>
      {!online && <p className="text-sm text-slate-500">Alterar cadastros exige conexão.</p>}
      {erro && !edGrupo && !edSub && <p className="text-sm text-red-700">{erro}</p>}
      <AvisoUsoCadastros erro={erroUso} />
      {edGrupo && !edGrupo.id && <div className="cartao">{formGrupo(edGrupo)}</div>}
      <p className="text-xs text-slate-500">Itens inativos somem do lançamento, mas continuam nas despesas antigas.</p>
      {cad.grupos.map((g) => {
        const subs = cad.subgrupos.filter((s) => s.grupo_id === g.id)
        return (
          <div key={g.id} className={`cartao p-0 ${g.ativo ? '' : 'opacity-60'}`}>
            <button className="flex w-full items-center justify-between px-3 py-3 text-left" onClick={() => setAberto(aberto === g.id ? null : g.id)}>
              <span className="font-medium">
                {g.nome}
                {g.sigla && <span className="ml-1.5 rounded bg-marca-100 px-1.5 py-0.5 text-xs font-semibold text-marca-800">{g.sigla}</span>}
                {g.conta_como_gasto === false && <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-800">transferência</span>}
                {!g.ativo && ' (inativo)'}
              </span>
              <span className="text-sm text-slate-500">{subs.filter((s) => s.ativo).length} subgrupos {aberto === g.id ? '▲' : '▼'}</span>
            </button>
            {aberto === g.id && (
              <div className="space-y-2 border-t border-slate-100 p-3">
                {edGrupo?.id === g.id && formGrupo(edGrupo)}
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secundario py-1 text-sm" disabled={!online} onClick={() => { setErro(null); setEdGrupo({ id: g.id, nome: g.nome, sigla: g.sigla ?? '', contaComoGasto: g.conta_como_gasto !== false }) }}>Editar</button>
                  <button className="btn-secundario py-1 text-sm" disabled={!online} onClick={() => alternar('grupos', g.id, g.ativo)}>{g.ativo ? 'Desativar' : 'Reativar'}</button>
                  <button className="btn-primario py-1 text-sm" disabled={!online} onClick={() => novoSub(g.id)}>+ Subgrupo</button>
                  <ExcluirCadastro tipo="grupo" id={g.id} nome={g.nome} usos={uso('grupo', g.id)} carregado={carregado}
                    detalhe={subs.length ? `Os ${subs.length} subgrupo(s) deste grupo também serão excluídos.` : undefined}
                    onExcluido={() => setAberto(null)} />
                </div>
                {edSub?.grupoId === g.id && (
                  <form onSubmit={salvarSub} className="flex flex-wrap items-center gap-2">
                    <input className="campo w-full min-w-0 sm:w-auto sm:flex-1" autoFocus placeholder="Nome do subgrupo (ex.: Mercado)" aria-label="Nome do subgrupo" value={edSub.nome} onChange={(e) => setEdSub({ ...edSub, nome: e.target.value })} />
                    <button className="btn-primario py-2">{edSub.id ? 'Salvar' : 'Adicionar'}</button>
                    <button type="button" className="btn-secundario py-2" onClick={() => { setEdSub(null); setErro(null) }}>Cancelar</button>
                    {erro && <p className="w-full text-sm text-red-700">{erro}</p>}
                  </form>
                )}
                <ul className="divide-y divide-slate-100">
                  {subs.map((s) => {
                    // "Outros" existe em todo grupo e não pode ser renomeado, desativado nem excluído.
                    const obrigatorio = s.nome.trim().toLowerCase() === 'outros'
                    return (
                      <li key={s.id} className={`flex flex-wrap items-center justify-between gap-1 py-2 text-sm ${s.ativo ? '' : 'opacity-50'}`}>
                        <span>
                          {s.nome}
                          {!s.ativo && ' (inativo)'}
                          {obrigatorio && <span className="ml-1.5 text-xs text-slate-500">(obrigatório)</span>}
                        </span>
                        {!obrigatorio && (
                          <span className="flex flex-wrap items-center justify-end gap-1">
                            <button className="rounded px-2 py-1 text-marca-700 hover:bg-marca-50" disabled={!online} onClick={() => renomearSub(s)}>Renomear</button>
                            <button className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100" disabled={!online} onClick={() => alternar('subgrupos', s.id, s.ativo)}>{s.ativo ? 'Desativar' : 'Reativar'}</button>
                            <ExcluirCadastro tipo="subgrupo" id={s.id} nome={s.nome} usos={uso('subgrupo', s.id)} carregado={carregado} className="self-center" />
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
