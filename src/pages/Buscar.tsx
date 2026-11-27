import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCadastros } from '../lib/cadastros'
import { buscarHistorico, LIMITE_BUSCA } from '../lib/consultas'
import { normalizarTexto } from '../lib/busca'
import { formatarBRL } from '../lib/dinheiro'
import { useOnline } from '../lib/online'
import { formatarData } from '../lib/parcelas'
import { mensagemErro } from '../lib/supabase'

interface Pedido {
  termo: string
  ini: string
  fim: string
}

/** Busca por termos na loja e na descrição, em todo o histórico (ou num período). */
export default function Buscar() {
  const cad = useCadastros()
  const online = useOnline()
  const navigate = useNavigate()
  const [termo, setTermo] = useState('')
  const [ini, setIni] = useState('')
  const [fim, setFim] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [pedido, setPedido] = useState<Pedido | null>(null)

  const q = useQuery({
    queryKey: ['historico', pedido],
    queryFn: () => buscarHistorico(pedido!.termo, pedido!.ini || null, pedido!.fim || null),
    enabled: !!pedido && online,
  })

  function pesquisar(e: FormEvent) {
    e.preventDefault()
    if (!normalizarTexto(termo)) return setAviso('Digite pelo menos uma palavra para buscar.')
    if (ini && fim && ini > fim) return setAviso('A data inicial é posterior à data final.')
    setAviso(null)
    setPedido({ termo, ini, fim })
  }

  const nome = (lista: { id: string; nome: string }[], id: string | null) => lista.find((x) => x.id === id)?.nome ?? ''
  const resultados = q.data ?? []
  const total = resultados.reduce((s, d) => s + d.valor_centavos, 0)
  // A lista vem da mais recente para a mais antiga.
  const maisRecente = resultados[0]
  const primeira = resultados[resultados.length - 1]

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Buscar no histórico</h2>
        <Link to="/despesas" className="btn-secundario px-3 py-1 text-sm">‹ Despesas</Link>
      </div>

      <form onSubmit={pesquisar} className="cartao space-y-3">
        <div>
          <label className="rotulo" htmlFor="termo">Palavras na loja ou na descrição</label>
          <input id="termo" className="campo" placeholder="Ex.: notebook, ração gato" value={termo} onChange={(e) => setTermo(e.target.value)} autoFocus />
          <p className="mt-1 text-xs text-slate-500">Todas as palavras precisam aparecer. Não diferencia maiúsculas nem acentos.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="rotulo" htmlFor="ini">De (opcional)</label>
            <input id="ini" type="date" className="campo" value={ini} onChange={(e) => setIni(e.target.value)} />
          </div>
          <div>
            <label className="rotulo" htmlFor="fim">Até (opcional)</label>
            <input id="fim" type="date" className="campo" value={fim} onChange={(e) => setFim(e.target.value)} />
          </div>
        </div>
        {aviso && <p className="text-sm text-red-700">{aviso}</p>}
        <div className="flex gap-2">
          <button className="btn-primario flex-1 py-2" disabled={!online}>Buscar</button>
          {(ini || fim) && (
            <button type="button" className="btn-secundario" onClick={() => { setIni(''); setFim('') }}>Todo o histórico</button>
          )}
        </div>
        {!online && <p className="text-sm text-slate-500">A busca no histórico precisa de internet.</p>}
      </form>

      {pedido && q.isLoading && <p className="text-slate-500">Buscando…</p>}
      {q.error && <p className="text-red-700">{mensagemErro(q.error)}</p>}

      {pedido && q.data && resultados.length === 0 && (
        <p className="text-center text-slate-500">Nenhuma despesa encontrada para "{pedido.termo}".</p>
      )}

      {pedido && q.data && resultados.length > 0 && (
        <div className="cartao space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold">{resultados.length} compra(s) encontrada(s)</span>
            <span className="font-bold tabular-nums">{formatarBRL(total)}</span>
          </div>
          <p className="text-slate-600">
            Primeira vez: <strong>{formatarData(primeira.data)}</strong> · Última vez: <strong>{formatarData(maisRecente.data)}</strong>
          </p>
          {resultados.length >= LIMITE_BUSCA && (
            <p className="rounded bg-amber-50 p-2 text-amber-800">
              Mostrando as {LIMITE_BUSCA} mais recentes. Refine as palavras ou o período para ver mais.
            </p>
          )}
        </div>
      )}

      {resultados.length > 0 && (
        <div className="cartao divide-y divide-slate-100 p-0">
          {resultados.map((d) => (
            <button key={d.id} onClick={() => navigate(`/despesas/${d.id}`)} className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50">
              <span className="w-24 shrink-0 pt-0.5 text-xs text-slate-500">{formatarData(d.data)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{d.loja || nome(cad.subgrupos, d.subgrupo_id)}</span>
                {d.descricao && <span className="block truncate text-sm">{d.descricao}</span>}
                <span className="block truncate text-xs text-slate-500">
                  {nome(cad.grupos, d.grupo_id)} › {nome(cad.subgrupos, d.subgrupo_id)} · {nome(cad.formas, d.forma_pagamento_id)}
                  {d.qtd_parcelas > 1 ? ` · ${d.qtd_parcelas}x` : ''}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{formatarBRL(d.valor_centavos)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
