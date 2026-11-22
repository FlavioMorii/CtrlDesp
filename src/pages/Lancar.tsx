import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import DespesaForm from '../components/DespesaForm'
import { useCadastros } from '../lib/cadastros'
import { contasParaForma, formVazio, type FormDespesa } from '../lib/despesa'
import { lembrarEscolha, ultimaConta, ultimaForma } from '../lib/prefs'
import { enfileirar, sincronizar, statusItem } from '../lib/sync'
import type { Conta, FormaPagamento, PayloadDespesa } from '../lib/tipos'
import { novoUUID } from '../lib/uuid'

type Aviso = { tipo: 'ok' | 'offline' | 'erro'; texto: string }

function novoForm(formas: FormaPagamento[], contas: Conta[], padrao: string | null, formaId?: string, contaId?: string | null): FormDespesa {
  const ativas = formas.filter((x) => x.ativo)
  const preferida = formaId ?? ultimaForma()
  const forma = ativas.find((x) => x.id === preferida) ?? ativas[0]
  if (!forma) return formVazio(novoUUID(), null, null, padrao)
  const compat = contasParaForma(contas, forma.id)
  let conta = contaId ?? ultimaConta(forma.id)
  if (!conta || !compat.some((c) => c.id === conta)) conta = compat.length === 1 && forma.exige_conta ? compat[0].id : null
  return formVazio(novoUUID(), forma.id, conta, padrao)
}

export default function Lancar() {
  const cad = useCadastros()
  const [form, setForm] = useState<FormDespesa | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)

  useEffect(() => {
    if (!form && cad.perfil) setForm(novoForm(cad.formas, cad.contas, cad.perfil.responsavel_padrao_id))
  }, [cad.perfil, cad.formas, cad.contas, form])

  useEffect(() => {
    if (!aviso || aviso.tipo === 'erro') return
    const t = setTimeout(() => setAviso(null), 3000)
    return () => clearTimeout(t)
  }, [aviso])

  async function salvar(payload: PayloadDespesa) {
    // Sempre grava localmente primeiro (§8.2) e depois tenta enviar.
    await enfileirar(payload)
    lembrarEscolha(payload.forma_pagamento_id, payload.conta_id)
    setForm(novoForm(cad.formas, cad.contas, cad.perfil?.responsavel_padrao_id ?? null, payload.forma_pagamento_id, payload.conta_id))
    await sincronizar()
    const item = await statusItem(payload.id)
    if (!item) setAviso({ tipo: 'ok', texto: 'Salvo' })
    else if (item.status === 'erro') setAviso({ tipo: 'erro', texto: `Não foi aceito pelo servidor: ${item.erro}` })
    else setAviso({ tipo: 'offline', texto: 'Salvo offline' })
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
      <DespesaForm key={form.id} inicial={form} textoSalvar="Salvar" onSalvar={salvar} autoFoco />
    </div>
  )
}
