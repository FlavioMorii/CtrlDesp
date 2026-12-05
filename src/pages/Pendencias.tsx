import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Conferencia from './Conferencia'
import ConferenciaFatura from './ConferenciaFatura'
import DespesaForm from '../components/DespesaForm'
import { useConfirmacao } from '../components/Confirmar'
import { appInstalado, ehIOS } from '../lib/armazenamento'
import { useCadastros } from '../lib/cadastros'
import { payloadParaForm } from '../lib/despesa'
import { formatarBRL } from '../lib/dinheiro'
import type { ItemFila } from '../lib/localdb'
import { useOnline } from '../lib/online'
import { formatarData } from '../lib/parcelas'
import { descartar, enfileirar, reenviar, sincronizar, useFila } from '../lib/sync'
import type { PayloadDespesa } from '../lib/tipos'

export default function Pendencias() {
  const fila = useFila()
  const cad = useCadastros()
  const online = useOnline()
  const [editando, setEditando] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const { confirmar, dialogo } = useConfirmacao()
  // Abas: fila de pendências (padrão), conferência de saldo e conferência de fatura.
  const [params, setParams] = useSearchParams()
  const abaParam = params.get('aba')
  const aba = abaParam === 'saldo' || abaParam === 'fatura' ? abaParam : 'fila'
  const abas = (
    <div className="flex flex-wrap gap-2 text-sm">
      {([['fila', 'Fila'], ['saldo', 'Conferência de saldo'], ['fatura', 'Conferência de fatura']] as const).map(([k, rotulo]) => (
        <button key={k} type="button" onClick={() => setParams(k === 'fila' ? {} : { aba: k })} className={`chip ${aba === k ? 'chip-on' : 'chip-off'}`}>
          {rotulo}
        </button>
      ))}
    </div>
  )

  const nome = (lista: { id: string; nome: string }[], id: string | null) => lista.find((x) => x.id === id)?.nome ?? ''

  async function sincronizarAgora() {
    setMsg(null)
    const r = await sincronizar()
    setMsg(r.semConexao ? 'Sem conexão: os itens continuam pendentes.' : `${r.enviados} enviado(s), ${r.erros} com erro.`)
  }

  async function salvarEdicao(payloads: PayloadDespesa[]) {
    for (const payload of payloads) await enfileirar(payload)
    setEditando(null)
    await sincronizar()
  }

  const renderItem = (item: ItemFila) => {
    const p = item.payload
    return (
      <div key={item.id} className="cartao space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold">
              {formatarBRL(p.valor_centavos)} · {p.loja || nome(cad.subgrupos, p.subgrupo_id)}
            </div>
            <div className="text-xs text-slate-500">
              {formatarData(p.data)} · {nome(cad.formas, p.forma_pagamento_id) || 'forma ?'}
              {p.conta_id ? ` · ${nome(cad.contas, p.conta_id)}` : ''}
              {p.qtd_parcelas > 1 ? ` · ${p.qtd_parcelas}x` : ''} · {nome(cad.grupos, p.grupo_id)} › {nome(cad.subgrupos, p.subgrupo_id)}
            </div>
          </div>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${item.status === 'erro' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
            {item.status === 'erro' ? 'erro' : item.status === 'enviando' ? 'enviando…' : 'pendente'}
          </span>
        </div>
        {item.erro && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{item.erro}</p>}
        {editando === item.id ? (
          <div className="border-t border-slate-100 pt-3">
            <DespesaForm
              inicial={payloadParaForm(p, cad.perfil?.responsavel_padrao_id ?? null)}
              textoSalvar="Salvar e reenviar"
              onSalvar={salvarEdicao}
              rodape={<button type="button" className="btn-secundario py-3" onClick={() => setEditando(null)}>Cancelar</button>}
            />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button className="btn-secundario py-1 text-sm" onClick={() => setEditando(item.id)}>Editar</button>
            {item.status === 'erro' && <button className="btn-primario py-1 text-sm" disabled={!online} onClick={() => reenviar(item.id)}>Reenviar</button>}
            <button className="btn-perigo py-1 text-sm" onClick={async () => { if (await confirmar('Descartar este lançamento? Ele não será enviado.')) await descartar(item.id) }}>
              Descartar
            </button>
          </div>
        )}
      </div>
    )
  }

  if (aba !== 'fila') {
    return (
      <div className="space-y-3">
        {abas}
        {aba === 'saldo' ? <Conferencia /> : <ConferenciaFatura />}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      {dialogo}
      {abas}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Pendências</h2>
        <button className="btn-primario py-1 text-sm" disabled={!online || fila.length === 0} onClick={sincronizarAgora}>Sincronizar agora</button>
      </div>
      {msg && <p className="text-sm text-slate-600">{msg}</p>}
      {fila.length > 0 && ehIOS() && !appInstalado() && (
        <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
          Atenção: no iPhone, pelo navegador, o Safari pode apagar lançamentos ainda não enviados se o site ficar dias sem uso.
          Envie-os assim que tiver conexão e instale o app na tela inicial.
        </p>
      )}
      {fila.length === 0 ? (
        <p className="text-center text-slate-500">Nada pendente. Todos os lançamentos foram enviados.</p>
      ) : (
        fila.map(renderItem)
      )}
    </div>
  )
}
