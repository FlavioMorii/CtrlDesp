import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useCadastros } from '../lib/cadastros'
import { buscarAReceber, marcarRecebido, receberDeTerceiro, receberItem, valorEmAberto, type ItemAReceber } from '../lib/consultas'
import { formatarBRL, parseBRL } from '../lib/dinheiro'
import { useOnline } from '../lib/online'
import { formatarData, formatarDiaMes, hojeISO, primeiroDiaDoMes, rotuloMesFatura } from '../lib/parcelas'
import { mensagemErro } from '../lib/supabase'

interface Bloco {
  chave: string
  titulo: string
  ordem: string
  itens: ItemAReceber[]
}

export default function AReceber() {
  const cad = useCadastros()
  const online = useOnline()
  const qc = useQueryClient()
  const [incluirRecebidos, setIncluirRecebidos] = useState(false)
  // Parcelas que ainda não venceram (data de desembolso futura): ocultas por padrão.
  const [mostrarNaoVencidas, setMostrarNaoVencidas] = useState(false)
  // Terceiros com a lista recolhida.
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set())
  const alternarRecolhido = (id: string) =>
    setRecolhidos((r) => { const n = new Set(r); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [dataReceb, setDataReceb] = useState(hojeISO())
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // Valores digitados nos campos de recebimento parcial, por parcela, e de "receber um valor", por terceiro.
  const [parciais, setParciais] = useState<Record<string, string>>({})
  const [porTerceiro, setPorTerceiro] = useState<Record<string, string>>({})
  const q = useQuery({ queryKey: ['a-receber', incluirRecebidos], queryFn: () => buscarAReceber(incluirRecebidos) })

  const nomeResp = (id: string) => cad.responsaveis.find((r) => r.id === id)?.nome ?? '?'
  const nomeConta = (id: string | null) => cad.contas.find((c) => c.id === id)?.nome ?? ''
  const nomeSub = (id: string) => cad.subgrupos.find((s) => s.id === id)?.nome ?? ''

  // Agrupa: terceiro → fatura (crédito) ou mês (demais formas).
  const porTerceiroBlocos = new Map<string, Map<string, Bloco>>()
  const hoje = hojeISO()
  for (const it of (q.data ?? []).filter((x) => mostrarNaoVencidas || x.parcela.data_desembolso <= hoje)) {
    const p = it.parcela
    const mes = p.mes_fatura ?? primeiroDiaDoMes(p.data_desembolso)
    const chave = p.mes_fatura ? `f|${p.despesa.conta_id}|${mes}` : `m|${mes}`
    const titulo = p.mes_fatura ? `Fatura ${nomeConta(p.despesa.conta_id)} ${rotuloMesFatura(mes)}` : `Pagamentos de ${rotuloMesFatura(mes)}`
    const blocos = porTerceiroBlocos.get(it.responsavel_id) ?? new Map<string, Bloco>()
    const b = blocos.get(chave) ?? { chave, titulo, ordem: mes + chave, itens: [] }
    b.itens.push(it)
    blocos.set(chave, b)
    porTerceiroBlocos.set(it.responsavel_id, blocos)
  }
  const terceiros = [...porTerceiroBlocos.entries()].sort((a, b) => nomeResp(a[0]).localeCompare(nomeResp(b[0]), 'pt-BR'))

  // Ações executam, mostram o resultado e atualizam a lista.
  async function executar(acao: () => Promise<string | null>) {
    setErro(null)
    setAviso(null)
    setOcupado(true)
    try {
      const msg = await acao()
      if (msg) setAviso(msg)
      await qc.invalidateQueries({ queryKey: ['a-receber'] })
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  // Marca ou desmarca o total de itens (fica recebido por completo ou volta a zero).
  const alternar = (responsavelId: string, itens: ItemAReceber[], recebido: boolean) =>
    executar(async () => {
      await marcarRecebido(responsavelId, itens.map((i) => i.parcela_id), recebido ? dataReceb : null)
      return null
    })

  const receberParcial = (i: ItemAReceber) =>
    executar(async () => {
      const valor = parseBRL(parciais[i.parcela_id] ?? '')
      if (valor === null || valor <= 0) throw new Error('Informe o valor recebido.')
      await receberItem(i.parcela_id, i.responsavel_id, valor, dataReceb)
      setParciais((p) => ({ ...p, [i.parcela_id]: '' }))
      return `Recebido ${formatarBRL(valor)}.`
    })

  const receberValorDoTerceiro = (respId: string) =>
    executar(async () => {
      const valor = parseBRL(porTerceiro[respId] ?? '')
      if (valor === null || valor <= 0) throw new Error('Informe o valor recebido.')
      const r = await receberDeTerceiro(respId, valor, dataReceb)
      setPorTerceiro((p) => ({ ...p, [respId]: '' }))
      return `${formatarBRL(valor)} recebidos de ${nomeResp(respId)}, dando baixa em ${r.parcelas} parcela(s), das compras mais antigas.`
    })

  const saldo = (itens: ItemAReceber[]) => itens.reduce((s, i) => s + valorEmAberto(i), 0)

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h2 className="text-lg font-semibold">A receber de terceiros</h2>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          Data do recebimento
          <input type="date" className="campo w-auto py-1" value={dataReceb} onChange={(e) => setDataReceb(e.target.value)} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={incluirRecebidos} onChange={(e) => setIncluirRecebidos(e.target.checked)} />
          Mostrar já recebidos
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={mostrarNaoVencidas} onChange={(e) => setMostrarNaoVencidas(e.target.checked)} />
          Mostrar ainda não vencidas
        </label>
      </div>
      {!online && <p className="text-sm text-slate-500">Sem conexão: esta tela precisa de internet.</p>}
      {q.isLoading && <p className="text-slate-500">Carregando…</p>}
      {(q.error || erro) && <p className="text-red-700">{erro ?? mensagemErro(q.error)}</p>}
      {aviso && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{aviso}</p>}
      {q.data && terceiros.length === 0 && <p className="text-center text-slate-500">Nada a receber. 🎉</p>}

      {terceiros.map(([respId, blocos]) => {
        const todos = [...blocos.values()].flatMap((b) => b.itens)
        return (
          <section key={respId} className="cartao space-y-3">
            <div className="flex items-baseline justify-between">
              <button type="button" onClick={() => alternarRecolhido(respId)} className="flex items-baseline gap-2 text-left" aria-expanded={!recolhidos.has(respId)}>
                <h3 className="text-base font-semibold">{nomeResp(respId)}</h3>
                <span className="text-xs text-slate-500">{recolhidos.has(respId) ? '▼ mostrar' : '▲ recolher'}</span>
              </button>
              <span className="text-lg font-bold tabular-nums">{formatarBRL(saldo(todos))} em aberto</span>
            </div>

            {!recolhidos.has(respId) && saldo(todos) > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-marca-50 p-2 text-sm">
                <span>Recebeu um valor de {nomeResp(respId)}?</span>
                <input
                  className="campo w-32 py-1"
                  inputMode="decimal"
                  placeholder="0,00"
                  aria-label={`Valor recebido de ${nomeResp(respId)}`}
                  value={porTerceiro[respId] ?? ''}
                  onChange={(e) => setPorTerceiro((p) => ({ ...p, [respId]: e.target.value }))}
                />
                <button className="btn-primario py-1 text-sm" disabled={ocupado || !online} onClick={() => receberValorDoTerceiro(respId)}>
                  Dar baixa nos mais antigos
                </button>
              </div>
            )}

            {!recolhidos.has(respId) && [...blocos.values()].sort((a, b) => a.ordem.localeCompare(b.ordem)).map((b) => {
              const pendentes = b.itens.filter((i) => !i.recebido_em)
              return (
                <div key={b.chave} className="rounded-lg border border-slate-100">
                  <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-sm">
                    <span className="font-medium">{b.titulo}</span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">{formatarBRL(saldo(b.itens))}</span>
                      {pendentes.length > 1 && (
                        <button className="btn-secundario px-2 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => alternar(respId, pendentes, true)}>
                          Receber tudo
                        </button>
                      )}
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {b.itens
                      .sort((x, y) => x.parcela.despesa.data.localeCompare(y.parcela.despesa.data))
                      .map((i) => {
                        const d = i.parcela.despesa
                        const aberto = valorEmAberto(i)
                        const parcial = !i.recebido_em && Number(i.recebido_centavos) > 0
                        return (
                          <li key={i.parcela_id} className="space-y-2 px-3 py-2 text-sm">
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                className="h-5 w-5 accent-marca-700"
                                checked={!!i.recebido_em}
                                disabled={ocupado || !online}
                                onChange={(e) => alternar(respId, [i], e.target.checked)}
                                aria-label="Recebido por completo"
                              />
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate ${i.recebido_em ? 'text-slate-400 line-through' : ''}`}>
                                  {formatarDiaMes(d.data)} · {d.loja || nomeSub(d.subgrupo_id)}
                                  {d.qtd_parcelas > 1 ? ` (${i.parcela.numero}/${d.qtd_parcelas})` : ''}
                                </span>
                                {i.recebido_em && <span className="block text-xs text-marca-700">recebido em {formatarData(i.recebido_em)}</span>}
                                {parcial && (
                                  <span className="block text-xs text-amber-700">
                                    recebido {formatarBRL(Number(i.recebido_centavos))} de {formatarBRL(Number(i.valor_centavos))}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-right tabular-nums">
                                {formatarBRL(aberto)}
                                {parcial && <span className="block text-xs text-slate-500">em aberto</span>}
                              </span>
                            </div>
                            {!i.recebido_em && (
                              <div className="flex items-center gap-2 pl-8">
                                <input
                                  className="campo w-28 py-1 text-sm"
                                  inputMode="decimal"
                                  placeholder="valor parcial"
                                  aria-label="Valor recebido nesta parcela"
                                  value={parciais[i.parcela_id] ?? ''}
                                  onChange={(e) => setParciais((p) => ({ ...p, [i.parcela_id]: e.target.value }))}
                                />
                                <button className="btn-secundario py-1 text-xs" disabled={ocupado || !online} onClick={() => receberParcial(i)}>
                                  Receber
                                </button>
                              </div>
                            )}
                          </li>
                        )
                      })}
                  </ul>
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
