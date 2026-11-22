import { useState } from 'react'
import ExcluirCadastro, { AvisoUsoCadastros, useUsoCadastros } from '../components/ExcluirCadastro'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import { useOnline } from '../lib/online'
import { mensagemErro, supabase } from '../lib/supabase'

export default function Grupos() {
  const cad = useCadastros()
  const online = useOnline()
  const [erro, setErro] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const { uso, carregado, erro: erroUso } = useUsoCadastros()

  async function executar(acao: () => PromiseLike<{ error: unknown }>) {
    setErro(null)
    const { error } = await acao()
    if (error) return setErro(mensagemErro(error))
    await atualizarCadastros()
  }

  const pedirNome = (atual = '') => {
    const n = window.prompt('Nome:', atual)?.trim()
    return n ? n : null
  }

  function novoGrupo() {
    const nome = pedirNome()
    if (nome) void executar(() => supabase.from('grupos').insert({ nome }))
  }
  function novoSub(grupo_id: string) {
    const nome = pedirNome()
    if (nome) void executar(() => supabase.from('subgrupos').insert({ grupo_id, nome }))
  }
  function renomear(tabela: 'grupos' | 'subgrupos', id: string, atual: string) {
    const nome = pedirNome(atual)
    if (nome && nome !== atual) void executar(() => supabase.from(tabela).update({ nome }).eq('id', id))
  }
  function alternar(tabela: 'grupos' | 'subgrupos', id: string, ativo: boolean) {
    void executar(() => supabase.from(tabela).update({ ativo: !ativo }).eq('id', id))
  }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Grupos e subgrupos</h2>
        <button className="btn-primario py-1" disabled={!online} onClick={novoGrupo}>+ Grupo</button>
      </div>
      {!online && <p className="text-sm text-slate-500">Alterar cadastros exige conexão.</p>}
      {erro && <p className="text-sm text-red-700">{erro}</p>}
      <AvisoUsoCadastros erro={erroUso} />
      <p className="text-xs text-slate-500">Itens inativos somem do lançamento, mas continuam nas despesas antigas.</p>
      {cad.grupos.map((g) => {
        const subs = cad.subgrupos.filter((s) => s.grupo_id === g.id)
        return (
          <div key={g.id} className={`cartao p-0 ${g.ativo ? '' : 'opacity-60'}`}>
            <button className="flex w-full items-center justify-between px-3 py-3 text-left" onClick={() => setAberto(aberto === g.id ? null : g.id)}>
              <span className="font-medium">{g.nome}{!g.ativo && ' (inativo)'}</span>
              <span className="text-sm text-slate-500">{subs.filter((s) => s.ativo).length} subgrupos {aberto === g.id ? '▲' : '▼'}</span>
            </button>
            {aberto === g.id && (
              <div className="space-y-2 border-t border-slate-100 p-3">
                <div className="flex flex-wrap gap-2">
                  <button className="btn-secundario py-1 text-sm" disabled={!online} onClick={() => renomear('grupos', g.id, g.nome)}>Renomear</button>
                  <button className="btn-secundario py-1 text-sm" disabled={!online} onClick={() => alternar('grupos', g.id, g.ativo)}>{g.ativo ? 'Desativar' : 'Reativar'}</button>
                  <button className="btn-primario py-1 text-sm" disabled={!online} onClick={() => novoSub(g.id)}>+ Subgrupo</button>
                  <ExcluirCadastro tipo="grupo" id={g.id} nome={g.nome} usos={uso('grupo', g.id)} carregado={carregado}
                    detalhe={subs.length ? `Os ${subs.length} subgrupo(s) deste grupo também serão excluídos.` : undefined}
                    onExcluido={() => setAberto(null)} />
                </div>
                <ul className="divide-y divide-slate-100">
                  {subs.map((s) => (
                    <li key={s.id} className={`flex flex-wrap items-center justify-between gap-1 py-2 text-sm ${s.ativo ? '' : 'opacity-50'}`}>
                      <span>{s.nome}{!s.ativo && ' (inativo)'}</span>
                      <span className="flex flex-wrap items-center justify-end gap-1">
                        <button className="rounded px-2 py-1 text-marca-700 hover:bg-marca-50" disabled={!online} onClick={() => renomear('subgrupos', s.id, s.nome)}>Renomear</button>
                        <button className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100" disabled={!online} onClick={() => alternar('subgrupos', s.id, s.ativo)}>{s.ativo ? 'Desativar' : 'Reativar'}</button>
                        <ExcluirCadastro tipo="subgrupo" id={s.id} nome={s.nome} usos={uso('subgrupo', s.id)} carregado={carregado} className="self-center" />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
