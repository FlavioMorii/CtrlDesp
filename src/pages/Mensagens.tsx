import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useConfirmacao } from '../components/Confirmar'
import { useCadastros } from '../lib/cadastros'
import { formatarBRL, parseBRL } from '../lib/dinheiro'
import { analisarMensagem, sugerirLancamento, type SugestaoLancamento } from '../lib/mensagem'
import { atualizarMensagem, excluirMensagem, guardarMensagem, useMensagens } from '../lib/mensagens'
import { formatarData, hojeISO } from '../lib/parcelas'
import { mensagemErro } from '../lib/supabase'
import { useDePara } from '../lib/deParaLojas'
import { useAlteracoesNaoSalvas } from '../lib/alteracoes'

/** Mensagens a lançar: textos de banco (viram lançamento) ou lembretes para a família. */
export default function Mensagens() {
  const cad = useCadastros()
  const navigate = useNavigate()
  const q = useMensagens()
  const { confirmar, dialogo } = useConfirmacao()
  const [texto, setTexto] = useState('')
  const [editandoId, setEditandoId] = useState<string | null>(null)
  // Mensagem colada ou alterada e ainda não guardada.
  const textoOriginal = editandoId ? ((q.data ?? []).find((m) => m.id === editandoId)?.texto ?? '') : ''
  useAlteracoesNaoSalvas(texto.trim() !== textoOriginal.trim())
  const [sugestao, setSugestao] = useState<SugestaoLancamento | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  // Nome da loja como foi lançado antes (aprendido na conferência de fatura e ao lançar).
  const dePara = useDePara()
  const nomeUsuario = (id: string) => cad.perfis.find((p) => p.id === id)?.nome ?? '?'

  function analisar(t: string): SugestaoLancamento | null {
    const r = sugerirLancamento(t, hojeISO(), cad, dePara.data)
    if ('erro' in r) {
      setErro(r.erro)
      setSugestao(null)
      return null
    }
    setErro(null)
    return r
  }

  function analisarColada() {
    setAviso(null)
    setSugestao(analisar(texto))
  }

  function lancar(s: SugestaoLancamento, mensagemId: string | null) {
    navigate('/', { state: { sugestao: s, mensagemId } })
  }

  function limpar() {
    setTexto('')
    setEditandoId(null)
    setSugestao(null)
    setErro(null)
  }

  async function executar(acao: () => Promise<void>, msgOk: string) {
    setErro(null)
    setAviso(null)
    setOcupado(true)
    try {
      await acao()
      setAviso(msgOk)
      limpar()
      await q.refetch()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const guardar = () => executar(() => guardarMensagem(texto), 'Mensagem guardada. Toda a família pode vê-la e lançá-la depois.')
  const salvarEdicao = () => editandoId && executar(() => atualizarMensagem(editandoId, texto), 'Mensagem alterada.')

  function editar(id: string, t: string) {
    setEditandoId(id)
    setTexto(t)
    setSugestao(null)
    setErro(null)
    setAviso(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function excluir(id: string) {
    if (!(await confirmar('Excluir esta mensagem?'))) return
    await executar(() => excluirMensagem(id), 'Mensagem excluída.')
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {dialogo}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Mensagens a lançar</h2>
      </div>

      <section className="cartao space-y-3">
        <label className="rotulo" htmlFor="mensagem">
          {editandoId ? 'Editando mensagem' : 'Escreva ou cole uma mensagem (SMS do banco, WhatsApp ou lembrete)'}
        </label>
        <textarea
          id="mensagem"
          className="campo min-h-[7rem] font-normal"
          value={texto}
          onChange={(e) => { setTexto(e.target.value); setSugestao(null); setErro(null) }}
          placeholder="Ex.: Compra no cartão final 1234 em MERCADO XYZ R$ 150,30 em 12/11  —  ou  —  Lembrete: pagar a conta de luz"
        />
        <div className="flex flex-wrap gap-2">
          {editandoId ? (
            <>
              <button className="btn-primario flex-1 py-2" disabled={!texto.trim() || ocupado} onClick={salvarEdicao}>Salvar alteração</button>
              <button className="btn-secundario py-2" onClick={limpar}>Cancelar</button>
            </>
          ) : (
            <>
              <button className="btn-primario flex-1 py-2" disabled={!texto.trim() || ocupado} onClick={analisarColada}>Sugerir lançamento</button>
              <button className="btn-secundario py-2" disabled={!texto.trim() || ocupado} onClick={guardar}>Guardar</button>
            </>
          )}
        </div>
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        {aviso && <p className="text-sm text-emerald-700">{aviso}</p>}

        {sugestao && (
          <div className="space-y-2 rounded-lg border border-marca-200 bg-marca-50/40 p-3 text-sm">
            <div className="font-semibold">Sugestão: {formatarBRL(parseBRL(sugestao.valorTexto) ?? 0)} · {formatarData(sugestao.data)}</div>
            <div>Loja: {sugestao.loja || <span className="text-slate-500">(não encontrada)</span>}</div>
            <div>
              Forma: {cad.formas.find((f) => f.id === sugestao.formaId)?.nome ?? <span className="text-slate-500">(não identificada)</span>}
              {sugestao.contaId && <> · Cartão: {cad.contas.find((c) => c.id === sugestao.contaId)?.nome}</>}
            </div>
            {sugestao.avisos.map((a) => <p key={a} className="text-amber-700">⚠ {a}</p>)}
            <button className="btn-primario w-full py-2" onClick={() => lancar(sugestao, null)}>Abrir no lançamento</button>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-600">Guardadas</h3>
        {q.isLoading && <p className="text-slate-500">Carregando…</p>}
        {q.error && <p className="text-red-700">{mensagemErro(q.error)}</p>}
        {q.data && q.data.length === 0 && <p className="text-sm text-slate-500">Nenhuma mensagem guardada.</p>}
        {(q.data ?? []).map((m) => {
          const temValor = analisarMensagem(m.texto, hojeISO()).valorCentavos !== null
          return (
            <div key={m.id} className="cartao space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>{nomeUsuario(m.criado_por)} · {formatarData(m.criado_em.slice(0, 10))}</span>
                <span className={`rounded-full px-2 py-0.5 ${temValor ? 'bg-violet-100 text-violet-800' : 'bg-slate-100 text-slate-700'}`}>
                  {temValor ? 'pode virar lançamento' : 'lembrete'}
                </span>
              </div>
              <p className="whitespace-pre-line text-slate-800">{m.texto}</p>
              <div className="flex flex-wrap gap-2">
                {temValor && (
                  <button className="btn-primario py-1 text-sm" onClick={() => { const r = analisar(m.texto); if (r) lancar(r, m.id) }}>Lançar</button>
                )}
                <button className="btn-secundario py-1 text-sm" onClick={() => editar(m.id, m.texto)}>Editar</button>
                <button className="btn-perigo py-1 text-sm" onClick={() => excluir(m.id)}>Excluir</button>
              </div>
            </div>
          )
        })}
      </section>
    </div>
  )
}
