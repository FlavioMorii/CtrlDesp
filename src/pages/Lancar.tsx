import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { excluirMensagem, useMensagens } from '../lib/mensagens'
import { dadosDePendente, excluirPendente, formDePendente, guardarPendente, usePendentes, type Pendente } from '../lib/pendentes'
import type { SugestaoLancamento } from '../lib/mensagem'
import DespesaForm from '../components/DespesaForm'
import { useCadastros } from '../lib/cadastros'
import { contasParaForma, formVazio, type FormDespesa } from '../lib/despesa'
import { hojeISO, type DataISO } from '../lib/parcelas'
import { lembrarEscolha, ultimaConta, ultimaForma } from '../lib/prefs'
import { enfileirar, sincronizar, statusItem } from '../lib/sync'
import type { Conta, FormaPagamento, PayloadDespesa } from '../lib/tipos'
import { novoUUID } from '../lib/uuid'
import { mensagemErro } from '../lib/supabase'
import { aprenderLoja } from '../lib/deParaLojas'
import { useAlteracoesNaoSalvas } from '../lib/alteracoes'

type Aviso = { tipo: 'ok' | 'offline' | 'erro'; texto: string }

/** Depois deste tempo parado e sem nada digitado, a data volta para hoje. */
const DATA_EXPIRA_MS = 30 * 60 * 1000

function novoForm(formas: FormaPagamento[], contas: Conta[], padrao: string | null, formaId?: string, contaId?: string | null, data?: DataISO): FormDespesa {
  const ativas = formas.filter((x) => x.ativo)
  const preferida = formaId ?? ultimaForma()
  const forma = ativas.find((x) => x.id === preferida) ?? ativas[0]
  const comData = (f: FormDespesa) => (data ? { ...f, data } : f)
  if (!forma) return comData(formVazio(novoUUID(), null, null, padrao))
  const compat = contasParaForma(contas, forma.id)
  let conta = contaId ?? ultimaConta(forma.id)
  if (!conta || !compat.some((c) => c.id === conta)) conta = compat.length === 1 && forma.exige_conta ? compat[0].id : null
  return comData(formVazio(novoUUID(), forma.id, conta, padrao))
}

export default function Lancar() {
  const cad = useCadastros()
  const [form, setForm] = useState<FormDespesa | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  // Controle para devolver a data a "hoje" quando o app fica parado (ex.: salvou à noite, abriu de manhã).
  const criadoEm = useRef(Date.now())
  const alterado = useRef(false)
  const formRef = useRef(form)
  // Vem de Mensagens: sugestão de lançamento e, se houver, a mensagem guardada que originou.
  const origem = useLocation().state as { sugestao?: SugestaoLancamento; mensagemId?: string | null; pendente?: Pendente; retornar?: string } | null
  const navigate = useNavigate()
  const mensagemRef = useRef<string | null>(null)
  const pendenteRef = useRef<string | null>(null)
  const sugestaoRef = useRef<SugestaoLancamento | null>(null)
  const mensagens = useMensagens()
  // Lançamentos guardados como pendentes (incompletos): um aviso leva à lista, no topo de Despesas.
  const pendentesQ = usePendentes()
  const qtdPendentes = pendentesQ.data?.length ?? 0
  const qc = useQueryClient()
  formRef.current = form

  // Algo digitado e ainda não salvo: trocar de tela avisa antes.
  const [sujo, setSujo] = useState(false)
  useAlteracoesNaoSalvas(sujo)
  const trocarForm = (f: FormDespesa) => {
    criadoEm.current = Date.now()
    alterado.current = false
    setSujo(false)
    setForm(f)
  }

  useEffect(() => {
    const aoVoltar = () => {
      const f = formRef.current
      if (document.visibilityState !== 'visible' || !f || alterado.current) return
      if (f.data !== hojeISO() && Date.now() - criadoEm.current > DATA_EXPIRA_MS) trocarForm({ ...f, id: novoUUID(), data: hojeISO() })
    }
    document.addEventListener('visibilitychange', aoVoltar)
    return () => document.removeEventListener('visibilitychange', aoVoltar)
  }, [])

  useEffect(() => {
    if (!form && cad.perfil) {
      const sug = origem?.sugestao
      const pend = origem?.pendente
      if (pend) {
        // Completar um lançamento pendente: abre com o que já foi preenchido.
        pendenteRef.current = pend.id
        trocarForm(formDePendente(pend, cad.perfil.responsavel_padrao_id))
      } else {
        const base = novoForm(cad.formas, cad.contas, cad.perfil.responsavel_padrao_id, sug?.formaId ?? undefined, sug?.contaId ?? undefined, sug?.data)
        mensagemRef.current = origem?.mensagemId ?? null
        sugestaoRef.current = sug ?? null
        // Sugestão do extrato traz a fatura da 1ª parcela: a parcela cai na fatura certa.
        trocarForm(sug ? { ...base, valorTexto: sug.valorTexto, loja: sug.loja, qtdParcelas: sug.parcelas, fatura: sug.primeiraFatura ? { mesFatura: sug.primeiraFatura, confirmada: true } : base.fatura } : base)
      }
    }
  }, [cad.perfil, cad.formas, cad.contas, form])

  useEffect(() => {
    if (!aviso || aviso.tipo === 'erro') return
    const t = setTimeout(() => setAviso(null), 3000)
    return () => clearTimeout(t)
  }, [aviso])

  // Guarda o lançamento atual como pendente, sem validar, e começa outro para não perder a tela.
  async function guardarAtual(f: FormDespesa) {
    try {
      await guardarPendente(dadosDePendente(f))
      await qc.invalidateQueries({ queryKey: ['pendentes'] })
      trocarForm(novoForm(cad.formas, cad.contas, cad.perfil?.responsavel_padrao_id ?? null))
      setAviso({ tipo: 'ok', texto: 'Guardado como pendente para completar depois' })
    } catch (e) {
      setAviso({ tipo: 'erro', texto: mensagemErro(e) })
    }
  }

  async function salvar(payloads: PayloadDespesa[]) {
    // Sempre grava localmente primeiro (§8.2) e depois tenta enviar. Compra dividida = uma despesa por parte.
    for (const payload of payloads) await enfileirar(payload)
    const primeiro = payloads[0]
    lembrarEscolha(primeiro.forma_pagamento_id, primeiro.conta_id)
    // Veio de uma sugestão (mensagem ou extrato) e a loja foi trocada: aprende o de-para para a próxima vez.
    // Só o primeiro lançamento salvo vem da sugestão; os seguintes são lançamentos novos.
    const sug = sugestaoRef.current
    sugestaoRef.current = null
    if (sug?.lojaOrigem && primeiro.loja && primeiro.loja.trim() !== sug.loja.trim() && navigator.onLine) {
      const loja = primeiro.loja
      void aprenderLoja(sug.lojaOrigem, loja)
        .then(() => qc.invalidateQueries({ queryKey: ['de-para-lojas'] }))
        .catch(() => undefined)
    }
    // Se o lançamento veio de um pendente, ele sai da lista de pendentes.
    if (pendenteRef.current) {
      const id = pendenteRef.current
      pendenteRef.current = null
      await excluirPendente(id).catch(() => undefined)
      await qc.invalidateQueries({ queryKey: ['pendentes'] })
    }
    // Se o lançamento veio de uma mensagem guardada, ela sai da lista.
    if (mensagemRef.current) {
      const id = mensagemRef.current
      mensagemRef.current = null
      await excluirMensagem(id).catch(() => undefined)
      await qc.invalidateQueries({ queryKey: ['mensagens'] })
    }
    // Mantém forma, conta e data para lançar vários comprovantes seguidos.
    trocarForm(novoForm(cad.formas, cad.contas, cad.perfil?.responsavel_padrao_id ?? null, primeiro.forma_pagamento_id, primeiro.conta_id, primeiro.data))
    await sincronizar()
    const itens = await Promise.all(payloads.map((p) => statusItem(p.id)))
    const comErro = itens.find((i) => i?.status === 'erro')
    // Veio de outra tela (ex.: Conferência de fatura): volta para ela depois de salvar, para seguir o tratamento.
    if (origem?.retornar && !comErro) {
      navigate(origem.retornar)
      return
    }
    const sufixo = payloads.length > 1 ? ` (${payloads.length} partes)` : ''
    if (comErro) setAviso({ tipo: 'erro', texto: `Não foi aceito pelo servidor: ${comErro.erro}` })
    else if (itens.some(Boolean)) setAviso({ tipo: 'offline', texto: `Salvo offline${sufixo}` })
    else setAviso({ tipo: 'ok', texto: `Salvo${sufixo}` })
  }

  if (!cad.perfil) return <p className="text-slate-500">Carregando cadastros…</p>
  if (!cad.perfil.responsavel_padrao_id)
    return <p className="text-amber-700">Defina seu responsável padrão em <Link className="underline" to="/responsaveis">Cadastros › Responsáveis</Link>.</p>
  if (!form) return null

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-2 flex flex-wrap justify-end gap-2">
        {qtdPendentes > 0 && (
          <Link
            to="/despesas"
            state={{ verPendentes: true }}
            className="chip mr-auto border-amber-400 bg-amber-100 text-sm font-medium text-amber-900 hover:border-amber-600"
            title="Lançamentos guardados com dados faltando"
          >
            ⚠ {qtdPendentes} pendente{qtdPendentes > 1 ? 's' : ''} para completar
          </Link>
        )}
        <Link to="/mensagens" className="chip chip-off text-sm">✉ Mensagens a lançar{mensagens.data?.length ? ` (${mensagens.data.length})` : ''}</Link>
      </div>
      {aviso && (
        <div
          role="status"
          className={`fixed left-1/2 top-16 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lg ${
            aviso.tipo === 'ok' ? 'bg-marca-700 text-white' : aviso.tipo === 'offline' ? 'bg-amber-500 text-white' : 'bg-red-600 text-white'
          }`}
          onClick={() => setAviso(null)}
        >
          {aviso.tipo === 'ok' ? '✓ ' : aviso.tipo === 'offline' ? '⏳ ' : '✕ '}
          {aviso.texto}
          {aviso.tipo === 'erro' && <Link to="/pendencias" className="ml-2 underline">ver</Link>}
        </div>
      )}
      <DespesaForm
        key={form.id}
        inicial={form}
        textoSalvar="Salvar"
        onSalvar={salvar}
        autoFoco
        onAlterado={() => {
          alterado.current = true
          setSujo(true)
        }}
        podeDividirGrupos
        onGuardarPendente={guardarAtual}
      />
    </div>
  )
}
