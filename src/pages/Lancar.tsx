import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import DespesaForm from '../components/DespesaForm'
import { useCadastros } from '../lib/cadastros'
import { contasParaForma, formVazio, type FormDespesa } from '../lib/despesa'
import { hojeISO, type DataISO } from '../lib/parcelas'
import { lembrarEscolha, ultimaConta, ultimaForma } from '../lib/prefs'
import { enfileirar, sincronizar, statusItem } from '../lib/sync'
import type { Conta, FormaPagamento, PayloadDespesa } from '../lib/tipos'
import { novoUUID } from '../lib/uuid'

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
  formRef.current = form

  const trocarForm = (f: FormDespesa) => {
    criadoEm.current = Date.now()
    alterado.current = false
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
    if (!form && cad.perfil) trocarForm(novoForm(cad.formas, cad.contas, cad.perfil.responsavel_padrao_id))
  }, [cad.perfil, cad.formas, cad.contas, form])

  useEffect(() => {
    if (!aviso || aviso.tipo === 'erro') return
    const t = setTimeout(() => setAviso(null), 3000)
    return () => clearTimeout(t)
  }, [aviso])

  async function salvar(payloads: PayloadDespesa[]) {
    // Sempre grava localmente primeiro (§8.2) e depois tenta enviar. Compra dividida = uma despesa por parte.
    for (const payload of payloads) await enfileirar(payload)
    const primeiro = payloads[0]
    lembrarEscolha(primeiro.forma_pagamento_id, primeiro.conta_id)
    // Mantém forma, conta e data para lançar vários comprovantes seguidos.
    trocarForm(novoForm(cad.formas, cad.contas, cad.perfil?.responsavel_padrao_id ?? null, primeiro.forma_pagamento_id, primeiro.conta_id, primeiro.data))
    await sincronizar()
    const itens = await Promise.all(payloads.map((p) => statusItem(p.id)))
    const comErro = itens.find((i) => i?.status === 'erro')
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
      <DespesaForm key={form.id} inicial={form} textoSalvar="Salvar" onSalvar={salvar} autoFoco onAlterado={() => (alterado.current = true)} podeDividirGrupos />
    </div>
  )
}
