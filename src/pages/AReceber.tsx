import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import AcompanhamentoTerceiro from '../components/AcompanhamentoTerceiro'
import { useCadastros } from '../lib/cadastros'
import { buscarAReceber, marcarRecebido, receberDeTerceiro, receberItem, valorEmAberto, type ItemAReceber } from '../lib/consultas'
import { formatarBRL, parseBRL } from '../lib/dinheiro'
import { buscarRecebimentos, registrarRecebimento } from '../lib/recebimentos'
import { useOnline } from '../lib/online'
import { formatarData, formatarDiaMes, hojeISO, primeiroDiaDoMes, rotuloMesFatura } from '../lib/parcelas'
import { mensagemErro } from '../lib/supabase'

interface Bloco {
  chave: string
  titulo: string
  ordem: string
  itens: ItemAReceber[]
}

/** Identifica um item (uma parcela de um responsável). */
const chaveItem = (i: ItemAReceber) => `${i.parcela_id}|${i.responsavel_id}`

export default function AReceber() {
  const cad = useCadastros()
  const online = useOnline()
  const qc = useQueryClient()
  const [incluirRecebidos, setIncluirRecebidos] = useState(false)
  // Parcelas que ainda não venceram (data de desembolso futura): ocultas por padrão.
  const [mostrarNaoVencidas, setMostrarNaoVencidas] = useState(false)
  // Agrupamento dos itens de cada terceiro: por mês (padrão) ou por cartão, com titular e adicionais juntos.
  const [agrupar, setAgrupar] = useState<'mes' | 'titular'>('mes')
  // Blocos (mês ou cartão) abertos, por terceiro. Começam todos recolhidos.
  const [blocosAbertos, setBlocosAbertos] = useState<Set<string>>(new Set())
  const alternarBloco = (id: string) =>
    setBlocosAbertos((r) => { const n = new Set(r); if (n.has(id)) n.delete(id); else n.add(id); return n })
  // Terceiros com a lista aberta. Começam todos recolhidos.
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const alternarAberto = (id: string) =>
    setAbertos((r) => { const n = new Set(r); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [dataReceb, setDataReceb] = useState(hojeISO())
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  // Valores digitados nos campos de recebimento parcial, por parcela, e de "receber um valor", por terceiro.
  const [parciais, setParciais] = useState<Record<string, string>>({})
  const [descParciais, setDescParciais] = useState<Record<string, string>>({})
  const [porTerceiro, setPorTerceiro] = useState<Record<string, string>>({})
  // Data e descrição opcionais do recebimento de cada terceiro (sem data, vale a data do topo da tela).
  const [dataTerceiro, setDataTerceiro] = useState<Record<string, string>>({})
  const [descTerceiro, setDescTerceiro] = useState<Record<string, string>>({})
  const q = useQuery({ queryKey: ['a-receber', incluirRecebidos], queryFn: () => buscarAReceber(incluirRecebidos) })
  const historico = useQuery({ queryKey: ['recebimentos'], queryFn: buscarRecebimentos })

  const nomeResp = (id: string) => cad.responsaveis.find((r) => r.id === id)?.nome ?? '?'
  const nomeConta = (id: string | null) => cad.contas.find((c) => c.id === id)?.nome ?? ''
  const nomeSub = (id: string) => cad.subgrupos.find((s) => s.id === id)?.nome ?? ''

  const hoje = hojeISO()
  const visiveis = (q.data ?? []).filter((x) => mostrarNaoVencidas || x.parcela.data_desembolso <= hoje)

  // Partes de uma mesma compra (ex.: cartão + cashback) viram uma linha só: a principal é a do cartão.
  // Chave: compra + terceiro (uma compra pode ter mais de um terceiro).
  const chaveCompra = (it: ItemAReceber) => (it.parcela.despesa.compra_id ? it.parcela.despesa.compra_id + "|" + it.responsavel_id : null)
  const porCompra = new Map<string, ItemAReceber[]>()
  for (const it of visiveis) {
    const c = chaveCompra(it)
    if (c) porCompra.set(c, [...(porCompra.get(c) ?? []), it])
  }
  const unidadeDo = (it: ItemAReceber): ItemAReceber[] => {
    const c = chaveCompra(it)
    const grupo = c ? porCompra.get(c) ?? [] : []
    return grupo.length > 1 ? grupo : [it]
  }
  const principalDo = (unidade: ItemAReceber[]) => unidade.find((x) => x.parcela.mes_fatura) ?? unidade[0]
  // Itens que são parte de uma linha já mostrada (não aparecem de novo).
  const secundarios = new Set<string>()
  const unidadePorChave = new Map<string, ItemAReceber[]>()

  // Agrupa: terceiro → fatura (crédito) ou mês (demais formas).
  const porTerceiroBlocos = new Map<string, Map<string, Bloco>>()
  for (const it of visiveis) {
    const unidade = unidadeDo(it)
    const principal = principalDo(unidade)
    if (principal !== it) {
      secundarios.add(chaveItem(it))
      continue
    }
    unidadePorChave.set(chaveItem(it), unidade)
    const p = it.parcela
    const mes = p.mes_fatura ?? primeiroDiaDoMes(p.data_desembolso)
    let chave: string
    let titulo: string
    if (agrupar === 'mes') {
      // Um bloco por mês: todos os cartões e pagamentos do mês juntos.
      chave = `m|${mes}`
      titulo = `Mês ${rotuloMesFatura(mes)}`
    } else {
      // Um bloco por cartão, com titular e adicionais juntos (o titular é a conta de referência).
      const titularId = cad.contas.find((c) => c.id === p.despesa.conta_id)?.titular_id ?? p.despesa.conta_id
      chave = p.mes_fatura ? `f|${titularId}|${mes}` : `m|${mes}`
      titulo = p.mes_fatura ? `Cartão ${nomeConta(titularId)} ${rotuloMesFatura(mes)}` : `Pagamentos de ${rotuloMesFatura(mes)}`
    }
    const blocos = porTerceiroBlocos.get(it.responsavel_id) ?? new Map<string, Bloco>()
    const b = blocos.get(chave) ?? { chave, titulo, ordem: mes + chave, itens: [] }
    // A linha inclui as partes da compra: entram no bloco (para o total), e só a linha principal aparece.
    b.itens.push(...unidade)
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
      await qc.invalidateQueries({ queryKey: ['recebimentos'] })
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
      await registrarRecebimento({ responsavelId: i.responsavel_id, valor, data: dataReceb, descricao: descParciais[i.parcela_id] ?? null, origem: 'parcela' })
      setParciais((p) => ({ ...p, [i.parcela_id]: '' }))
      setDescParciais((p) => ({ ...p, [i.parcela_id]: '' }))
      return `Recebido ${formatarBRL(valor)}.`
    })

  const receberValorDoTerceiro = (respId: string) =>
    executar(async () => {
      const valor = parseBRL(porTerceiro[respId] ?? '')
      if (valor === null || valor <= 0) throw new Error('Informe o valor recebido.')
      const data = dataTerceiro[respId] || dataReceb
      const r = await receberDeTerceiro(respId, valor, data)
      await registrarRecebimento({ responsavelId: respId, valor, data, descricao: descTerceiro[respId] ?? null, origem: 'terceiro' })
      setPorTerceiro((p) => ({ ...p, [respId]: '' }))
      setDescTerceiro((p) => ({ ...p, [respId]: '' }))
      setDataTerceiro((p) => ({ ...p, [respId]: '' }))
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
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-600">Agrupar por:</span>
        <button type="button" onClick={() => setAgrupar('mes')} className={`chip ${agrupar === 'mes' ? 'chip-on' : 'chip-off'}`}>Mês</button>
        <button type="button" onClick={() => setAgrupar('titular')} className={`chip ${agrupar === 'titular' ? 'chip-on' : 'chip-off'}`}>Cartão (titular e adicionais)</button>
      </div>
      {!online && <p className="text-sm text-slate-500">Sem conexão: esta tela precisa de internet.</p>}
      {q.isLoading && <p className="text-slate-500">Carregando…</p>}
      {(q.error || erro) && <p className="text-red-700">{erro ?? mensagemErro(q.error)}</p>}
      {aviso && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{aviso}</p>}
      {q.data && terceiros.length === 0 && <p className="text-center text-slate-500">Nada a receber. 🎉</p>}

      {terceiros.map(([respId, blocos]) => {
        const todos = [...blocos.values()].flatMap((b) => b.itens)
        const aberto = abertos.has(respId)
        const recebimentos = (historico.data ?? []).filter((r) => r.responsavel_id === respId)
        return (
          <section key={respId} className="cartao space-y-3">
            <div className="flex items-baseline justify-between">
              <button type="button" onClick={() => alternarAberto(respId)} className="flex items-baseline gap-2 text-left" aria-expanded={aberto}>
                <h3 className="text-base font-semibold">{nomeResp(respId)}</h3>
                <span className="text-xs text-slate-500">{aberto ? '▲ recolher' : '▼ mostrar'}</span>
              </button>
              <span className="text-lg font-bold tabular-nums">{formatarBRL(saldo(todos))} em aberto</span>
            </div>

            {aberto && saldo(todos) > 0 && (
              <div className="space-y-2 rounded-lg bg-marca-50 p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <label className="flex items-center gap-1">
                    Data (opcional)
                    <input
                      type="date"
                      className="campo w-auto py-1 text-sm"
                      aria-label={`Data do recebimento de ${nomeResp(respId)}`}
                      value={dataTerceiro[respId] ?? ''}
                      onChange={(e) => setDataTerceiro((p) => ({ ...p, [respId]: e.target.value }))}
                    />
                  </label>
                  <input
                    className="campo min-w-0 flex-1 py-1 text-sm"
                    placeholder="Descrição (opcional), ex.: Pix do mês"
                    aria-label={`Descrição do recebimento de ${nomeResp(respId)}`}
                    value={descTerceiro[respId] ?? ''}
                    onChange={(e) => setDescTerceiro((p) => ({ ...p, [respId]: e.target.value }))}
                  />
                </div>
              </div>
            )}

            {aberto && [...blocos.values()].sort((a, b) => a.ordem.localeCompare(b.ordem)).map((b) => {
              const pendentes = b.itens.filter((i) => !i.recebido_em)
              const chaveBloco = `${respId}|${b.chave}`
              const blocoAberto = blocosAbertos.has(chaveBloco)
              return (
                <div key={b.chave} className="rounded-lg border border-slate-100">
                  <div className="flex items-center justify-between gap-2 bg-slate-50 px-3 py-2 text-sm">
                    <button type="button" onClick={() => alternarBloco(chaveBloco)} className="min-w-0 truncate text-left font-medium" aria-expanded={blocoAberto}>
                      <span aria-hidden="true" className="mr-1 text-xs text-slate-500">{blocoAberto ? '▲' : '▼'}</span>
                      {b.titulo}
                    </button>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">{formatarBRL(saldo(b.itens))}</span>
                      {pendentes.length > 1 && (
                        <button className="btn-secundario px-2 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => alternar(respId, b.itens.filter((i) => !i.recebido_em), true)}>
                          Receber tudo
                        </button>
                      )}
                    </span>
                  </div>
                  {blocoAberto && (
                  <ul className="divide-y divide-slate-100">
                    {b.itens
                      .filter((i) => !secundarios.has(chaveItem(i)))
                      .sort((x, y) => x.parcela.despesa.data.localeCompare(y.parcela.despesa.data))
                      .map((i) => {
                        const d = i.parcela.despesa
                        const unidade = unidadePorChave.get(chaveItem(i)) ?? [i]
                        const multi = unidade.length > 1
                        const todosRecebidos = unidade.every((x) => !!x.recebido_em)
                        const emAberto = saldo(unidade)
                        const parcial = !multi && !i.recebido_em && Number(i.recebido_centavos) > 0
                        return (
                          <li key={chaveItem(i)} className="space-y-2 px-3 py-2 text-sm">
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                className="h-5 w-5 accent-marca-700"
                                checked={todosRecebidos}
                                disabled={ocupado || !online}
                                onChange={(e) => alternar(respId, unidade, e.target.checked)}
                                aria-label="Recebido por completo"
                              />
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate ${todosRecebidos ? 'text-slate-400 line-through' : ''}`}>
                                  {formatarDiaMes(d.data)} · {d.loja || nomeSub(d.subgrupo_id)}
                                  {!multi && d.qtd_parcelas > 1 ? ` (${i.parcela.numero}/${d.qtd_parcelas})` : ''}
                                  {agrupar === 'mes' && i.parcela.mes_fatura && d.conta_id ? ` · ${nomeConta(d.conta_id)}` : ''}
                                </span>
                                {multi && (
                                  <span className="block truncate text-xs text-slate-500">
                                    {unidade.map((x) => `${x.parcela.mes_fatura ? 'cartão' : 'cashback'} ${formatarBRL(valorEmAberto(x))}`).join(' + ')}
                                  </span>
                                )}
                                {!multi && i.recebido_em && <span className="block text-xs text-marca-700">recebido em {formatarData(i.recebido_em)}</span>}
                                {parcial && (
                                  <span className="block text-xs text-amber-700">
                                    recebido {formatarBRL(Number(i.recebido_centavos))} de {formatarBRL(Number(i.valor_centavos))}
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-right tabular-nums">
                                {formatarBRL(emAberto)}
                                {parcial && <span className="block text-xs text-slate-500">em aberto</span>}
                              </span>
                            </div>
                            {!multi && !i.recebido_em && (
                              <div className="flex flex-wrap items-center gap-2 pl-8">
                                <input
                                  className="campo w-28 py-1 text-sm"
                                  inputMode="decimal"
                                  placeholder="valor parcial"
                                  aria-label="Valor recebido nesta parcela"
                                  value={parciais[i.parcela_id] ?? ''}
                                  onChange={(e) => setParciais((p) => ({ ...p, [i.parcela_id]: e.target.value }))}
                                />
                                <input
                                  className="campo min-w-0 flex-1 py-1 text-sm"
                                  placeholder="descrição (opcional)"
                                  aria-label="Descrição do recebimento desta parcela"
                                  value={descParciais[i.parcela_id] ?? ''}
                                  onChange={(e) => setDescParciais((p) => ({ ...p, [i.parcela_id]: e.target.value }))}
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
                  )}
                </div>
              )
            })}

            {aberto && (
              <AcompanhamentoTerceiro respId={respId} nome={nomeResp(respId)} saldoAberto={saldo(todos)} pagamentos={recebimentos} online={online} mostrarNaoVencidas={mostrarNaoVencidas} />
            )}

            {aberto && recebimentos.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-slate-600">Recebimentos registrados ({recebimentos.length})</summary>
                <ul className="mt-2 divide-y divide-slate-100">
                  {recebimentos.slice(0, 30).map((r) => (
                    <li key={r.id} className="flex justify-between gap-2 py-1.5">
                      <span className="min-w-0 truncate text-xs text-slate-600">
                        {formatarData(r.data)} · {r.descricao || (r.origem === 'terceiro' ? 'recebimento' : 'parcela recebida')}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatarBRL(r.valor_centavos)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )
      })}
    </div>
  )
}
