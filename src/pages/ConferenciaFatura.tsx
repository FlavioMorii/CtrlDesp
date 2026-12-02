import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useCadastros } from '../lib/cadastros'
import {
  alertasVencimento,
  buscarLogConferencias,
  registrarProcessamento,
  buscarIgnorados,
  buscarLancamentosApp,
  buscarVinculos,
  chaveDoExtrato,
  compararFatura,
  desfazerIgnorado,
  desfazerVinculo,
  divergencias,
  lancamentoParaSugestao,
  resumoDoVinculo,
  salvarIgnorado,
  salvarVinculo,
  type IgnoradoSalvo,
  type LancamentoApp,
  type ResultadoFatura,
  type VinculoSalvo,
} from '../lib/conferenciaFatura'
import { decodificarArquivo, lerFaturaCsv, type FaturaCsv, type LancamentoFatura } from '../lib/faturaCsv'
import { formatarBRL } from '../lib/dinheiro'
import { ajustarValorParcela } from '../lib/ajusteParcela'
import { useEstadoSessao } from '../lib/estadoSessao'
import { formatarData, formatarDiaMes, rotuloMesFatura, rotuloMesLongo } from '../lib/parcelas'
import { useOnline } from '../lib/online'
import { mensagemErro } from '../lib/supabase'

/** Vínculo escolhido à mão, esperando a confirmação quando os dados divergem. */
interface Pedido {
  lanc: LancamentoFatura
  app: LancamentoApp
  motivos: string[]
}

/** Confere a fatura do cartão com o CSV exportado pelo banco. */
export default function ConferenciaFatura() {
  const cad = useCadastros()
  const online = useOnline()
  const navigate = useNavigate()
  // O arquivo fica na sessão: ao ir lançar uma compra e voltar, não é preciso escolher de novo.
  const [texto, setTexto] = useEstadoSessao<string | null>('conferencia-fatura-csv', null)
  const [nomeArq, setNomeArq] = useEstadoSessao<string>('conferencia-fatura-nome', '')
  const qc = useQueryClient()
  const logQ = useQuery({ queryKey: ['conferencias-log'], queryFn: buscarLogConferencias, enabled: online })
  const fatura: FaturaCsv | null = useMemo(() => (texto ? lerFaturaCsv(texto) : null), [texto])
  const [resultado, setResultado] = useState<ResultadoFatura | null>(null)
  // Vínculos salvos (feitos à mão nesta ou em conferências anteriores).
  const [vinculos, setVinculos] = useState<VinculoSalvo[]>([])
  // Linhas do extrato que a conferência desconsidera (pagamentos não lançados, estornos de teste).
  const [ignorados, setIgnorados] = useState<IgnoradoSalvo[]>([])
  const [escolhendo, setEscolhendo] = useState<{ lanc?: LancamentoFatura; app?: LancamentoApp } | null>(null)
  const [pedido, setPedido] = useState<Pedido | null>(null)
  // A confirmação fica no topo da lista; ao escolher um lançamento lá embaixo, a tela rola até ela.
  const caixaConfirmacao = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pedido) caixaConfirmacao.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [pedido])
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const cartoesCadastrados = cad.contas.filter((c) => c.ultimos_digitos)
  const finaisCadastrados = new Set(cartoesCadastrados.map((c) => c.ultimos_digitos as string))

  // Ao voltar de outra tela (ex.: depois de lançar ou alterar uma compra), refaz a conferência com o arquivo guardado.
  const autoRodou = useRef(false)
  useEffect(() => {
    if (!autoRodou.current && texto && online && cad.contas.length > 0) {
      autoRodou.current = true
      void comparar()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, online, cad.contas.length])

  async function escolherArquivo(arquivo: File | undefined) {
    setErro(null)
    setResultado(null)
    setEscolhendo(null)
    setPedido(null)
    if (!arquivo) return
    try {
      const novo = decodificarArquivo(await arquivo.arrayBuffer())
      const f = lerFaturaCsv(novo)
      if (!f.mesFatura) throw new Error('Não encontrei o mês da fatura no arquivo ("Fatura Aberta - Mês/Ano").')
      if (f.lancamentos.length === 0) throw new Error('Não encontrei a lista de lançamentos no arquivo.')
      setTexto(novo)
      setNomeArq(arquivo.name)
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  async function comparar() {
    if (!fatura?.mesFatura && !fatura?.mesVencimento) return
    setErro(null)
    setOcupado(true)
    try {
      const finais = new Set([...fatura.cartoes.map((c) => c.final), ...fatura.lancamentos.map((l) => l.final)])
      const contas = cartoesCadastrados.filter((c) => finais.has(c.ultimos_digitos as string)).map((c) => ({ id: c.id, final: c.ultimos_digitos as string }))
      const mesApp = fatura.mesVencimento ?? fatura.mesFatura!
      const [lancApp, salvos, ign] = await Promise.all([buscarLancamentosApp(mesApp, contas), buscarVinculos(), buscarIgnorados()])
      setVinculos(salvos)
      setIgnorados(ign)
      const r = compararFatura(fatura, lancApp, finaisCadastrados, salvos, new Set(ign.map((i) => i.chave_extrato)))
      setResultado(r)
      // Log do processamento: quem comparou, quando e o resultado.
      try {
        await registrarProcessamento(nomeArq, fatura, r)
        await qc.invalidateQueries({ queryKey: ['conferencias-log'] })
      } catch (e) {
        setErro(`Conferência feita, mas o log não foi gravado: ${mensagemErro(e)}`)
      }
      setEscolhendo(null)
      setPedido(null)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  // Grava o vínculo (vale para as próximas conferências) e compara de novo para refletir na tela.
  // Com ajustarValor, a parcela do app passa a ter o valor do extrato (a diferença vai para a última parcela).
  async function vincular(lanc: LancamentoFatura, app: LancamentoApp, opcoes: { ajustarValor: boolean; divergente: boolean }) {
    setErro(null)
    setOcupado(true)
    try {
      if (opcoes.ajustarValor) await ajustarValorParcela(app.despesaId, app.numero, lanc.valorCentavos)
      await salvarVinculo({ chave: chaveDoExtrato(lanc), a: app, divergente: opcoes.divergente, resumo: resumoDoVinculo(lanc, app) })
      setEscolhendo(null)
      setPedido(null)
      await comparar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  async function desfazer(v: VinculoSalvo) {
    setErro(null)
    setOcupado(true)
    try {
      await desfazerVinculo(v.id)
      await comparar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  // Desconsidera a linha do extrato (salva) e compara de novo.
  async function ignorar(l: LancamentoFatura) {
    setErro(null)
    setOcupado(true)
    try {
      await salvarIgnorado(l)
      await comparar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  async function considerarDeNovo(i: IgnoradoSalvo) {
    setErro(null)
    setOcupado(true)
    try {
      await desfazerIgnorado(i.id)
      await comparar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  // Vincula; se os dados divergirem, pede confirmação antes.
  function escolherPar(lanc: LancamentoFatura, app: LancamentoApp) {
    const motivos = divergencias(lanc, app)
    if (motivos.length === 0) void vincular(lanc, app, { ajustarValor: false, divergente: false })
    else setPedido({ lanc, app, motivos })
  }

  function criarLancamento(l: LancamentoFatura) {
    const mesApp = (fatura?.mesVencimento ?? fatura?.mesFatura) as string
    const sugestao = lancamentoParaSugestao(l, cartoesCadastrados.map((c) => ({ id: c.id, ultimos_digitos: c.ultimos_digitos, forma_pagamento_id: c.forma_pagamento_id })), mesApp)
    navigate('/', { state: { sugestao, retornar: '/conferencia-fatura' } })
  }

  const somaConfere = fatura && fatura.subtotalCentavos !== null
    ? fatura.lancamentos.reduce((s, l) => s + l.valorCentavos, 0) === fatura.subtotalCentavos
    : null

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h2 className="text-lg font-semibold">Conferência de fatura com o CSV</h2>
      <p className="text-sm text-slate-600">
        Escolha o arquivo CSV da fatura exportado do banco. O app compara cada lançamento com as parcelas da fatura,
        pelo final do cartão e pelo valor. O cartão precisa ter os 4 últimos dígitos cadastrados.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        className="campo py-1 text-sm"
        onChange={(e) => escolherArquivo(e.target.files?.[0])}
      />
      {!online && <p className="text-sm text-slate-500">Sem conexão: a comparação precisa de internet.</p>}
      {erro && <p className="text-red-700">{erro}</p>}

      {fatura && (
        <section className="cartao space-y-2 text-sm">
          <p>
            <span className="font-semibold">{rotuloMesLongo(fatura.mesFatura!)}</span> · {fatura.lancamentos.length} lançamentos
            {fatura.subtotalCentavos !== null && (
              <> · subtotal do banco {formatarBRL(fatura.subtotalCentavos)}{somaConfere === false ? ' (não bate com a soma das linhas)' : ''}</>
            )}
          </p>
          <ul className="space-y-0.5 text-slate-600">
            {fatura.cartoes.map((c) => (
              <li key={c.final}>
                Final {c.final}{c.valorCentavos !== null ? ` · ${formatarBRL(c.valorCentavos)}` : ''}{c.vencimento ? ` · vence ${formatarData(c.vencimento)}` : ''}
              </li>
            ))}
          </ul>
          {alertasVencimento(fatura.cartoes, cad.contas).map((aviso) => (
            <p key={aviso} className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{aviso}</p>
          ))}
          <button className="btn-primario" disabled={ocupado || !online} onClick={comparar}>
            {ocupado ? 'Comparando…' : resultado ? 'Comparar de novo' : 'Comparar com o app'}
          </button>
        </section>
      )}

      {resultado && (
        <div className="space-y-3">
          <p className="rounded-lg bg-slate-50 p-3 text-sm">
            <span className="font-semibold">{resultado.conferidos}</span> conferem
            {resultado.vinculadosSalvos > 0 && <span className="text-slate-500"> ({resultado.vinculadosSalvos} por vínculos salvos)</span>} ·{' '}
            <span className="font-semibold text-amber-700">{resultado.naoLancados.length}</span> no extrato e não lançados ·{' '}
            <span className="font-semibold text-red-700">{resultado.naoNoExtrato.length}</span> lançados e não no extrato
            <span className="mt-1 block text-xs text-slate-500">
              Soma do extrato {formatarBRL(resultado.somaExtratoCentavos)} · soma das parcelas no app {formatarBRL(resultado.somaAppCentavos)}
              {resultado.ignorados > 0 && ` · ${resultado.ignorados} linha(s) ignorada(s)`}
            </span>
          </p>

          {resultado.emOutraFatura.length > 0 && (
            <div className="cartao space-y-1">
              <h3 className="font-semibold">Conferidos, mas lançados em outra fatura</h3>
              <p className="text-xs text-slate-500">O app colocou estas parcelas num mês diferente do extrato. Confira o fechamento e o vencimento do cartão.</p>
              <ul className="divide-y divide-slate-100 text-sm">
                {resultado.emOutraFatura.map((x, i) => (
                  <li key={i} className="flex justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">
                      {formatarDiaMes(x.linha.data)} · {x.linha.descricao} · final {x.linha.final} · no app: fatura {rotuloMesFatura(x.app.mesFatura)}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatarBRL(x.linha.valorCentavos)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {resultado.finaisSemCadastro.length > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Cartões sem final cadastrado: {resultado.finaisSemCadastro.join(', ')}. Cadastre-os em Formas de pagamento (campo dígitos) para conferir.
            </p>
          )}

          {pedido && (
            <div ref={caixaConfirmacao} className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm space-y-2">
              <p className="font-medium text-amber-900">Os dados não batem:</p>
              <ul className="list-disc pl-5 text-amber-900">
                {pedido.motivos.map((m) => <li key={m}>{m}</li>)}
              </ul>
              {pedido.motivos.some((m) => m.startsWith('valor')) && (
                <p className="text-xs text-amber-900">
                  Ao ajustar, a parcela {pedido.app.numero}/{pedido.app.total} do app passa para {formatarBRL(pedido.lanc.valorCentavos)}.{' '}
                  {pedido.app.numero < pedido.app.total
                    ? `A diferença sai da última parcela (${pedido.app.total}/${pedido.app.total}); o total da compra não muda.`
                    : 'Como é a última parcela, o total da compra muda pela diferença.'}
                </p>
              )}
              <div className="flex gap-2">
                {pedido.motivos.some((m) => m.startsWith('valor')) && (
                  <button
                    className="btn-primario py-1 text-sm"
                    disabled={ocupado}
                    onClick={() => vincular(pedido.lanc, pedido.app, { ajustarValor: true, divergente: pedido.motivos.some((m) => !m.startsWith('valor')) })}
                  >
                    Vincular e ajustar o valor do app
                  </button>
                )}
                <button
                  className="btn-secundario py-1 text-sm"
                  disabled={ocupado}
                  onClick={() => vincular(pedido.lanc, pedido.app, { ajustarValor: false, divergente: true })}
                >
                  Vincular sem alterar
                </button>
                <button className="btn-secundario py-1 text-sm" onClick={() => setPedido(null)}>Cancelar</button>
              </div>
            </div>
          )}

          {ignorados.length > 0 && (
            <details className="cartao text-sm">
              <summary className="cursor-pointer font-semibold">Linhas ignoradas ({ignorados.length})</summary>
              <ul className="mt-2 divide-y divide-slate-100">
                {ignorados.map((i) => (
                  <li key={i.id} className="flex items-start justify-between gap-2 py-1.5">
                    <span className="min-w-0 text-xs text-slate-600">{i.resumo}</span>
                    <button className="btn-secundario shrink-0 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => considerarDeNovo(i)}>Considerar de novo</button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {vinculos.length > 0 && (
            <details className="cartao text-sm">
              <summary className="cursor-pointer font-semibold">Vínculos salvos ({vinculos.length})</summary>
              <ul className="mt-2 divide-y divide-slate-100">
                {vinculos.map((v) => (
                  <li key={v.id} className="flex items-start justify-between gap-2 py-1.5">
                    <span className="min-w-0 text-xs text-slate-600">
                      {v.resumo}{v.divergente && <span className="ml-1 text-amber-700">(valor/dados diferentes, confirmado)</span>}
                    </span>
                    <button className="btn-secundario shrink-0 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => desfazer(v)}>Desfazer</button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {resultado.naoLancados.length > 0 && (
            <div className="cartao space-y-1">
              <h3 className="font-semibold">No extrato e não lançados no app</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {resultado.naoLancados.map((l, i) => {
                  const aberto = escolhendo?.lanc === l
                  const sug = resultado.sugestoes.find((x) => x.linha === l)
                  return (
                    <li key={i} className="space-y-2 py-2">
                      <div className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">
                          {formatarDiaMes(l.data)} · {l.descricao} {l.parcela ? `(${l.parcela.numero}/${l.parcela.total})` : ''} · final {l.final}
                          {l.parcela && l.parcela.total > 1 ? ` · total estimado ${formatarBRL(l.valorCentavos * l.parcela.total)}` : ''}
                        </span>
                        <span className="shrink-0 tabular-nums">{formatarBRL(l.valorCentavos)}</span>
                      </div>
                      {sug && (
                        <div className="rounded bg-amber-50 p-2 text-xs text-amber-900">
                          No app parece ser a parcela {sug.app.numero}/{sug.app.total}, de {formatarBRL(sug.app.valorCentavos)}.{' '}
                          <button className="underline" disabled={ocupado || !online} onClick={() => escolherPar(l, sug.app)}>
                            Vincular a esta
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          className="btn-secundario py-1 text-xs"
                          disabled={ocupado || !online || !resultado.naoNoExtrato.length}
                          onClick={() => setEscolhendo(aberto ? null : { lanc: l })}
                        >
                          {aberto ? 'Cancelar vínculo' : 'Vincular a um lançamento do app'}
                        </button>
                        <button className="btn-primario py-1 text-xs" onClick={() => criarLancamento(l)}>Criar lançamento</button>
                        <button className="btn-secundario py-1 text-xs" disabled={ocupado || !online} onClick={() => ignorar(l)}>Ignorar esta linha</button>
                      </div>
                      {aberto && (
                        <select
                          className="campo py-1 text-sm"
                          defaultValue=""
                          disabled={ocupado}
                          onChange={(e) => {
                            const app = resultado.naoNoExtrato[Number(e.target.value)]
                            if (app) escolherPar(l, app)
                          }}
                        >
                          <option value="" disabled>Escolha o lançamento do app…</option>
                          {resultado.naoNoExtrato.map((a, j) => (
                            <option key={a.id} value={j}>
                              {formatarDiaMes(a.data)} · {a.loja ?? 'sem loja'} {a.total > 1 ? `(${a.numero}/${a.total}) · total ${formatarBRL(a.valorCompraCentavos)}` : ''} · final {a.final} · {formatarBRL(a.valorCentavos)}
                            </option>
                          ))}
                        </select>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {resultado.naoNoExtrato.length > 0 && (
            <div className="cartao space-y-1">
              <h3 className="font-semibold">Lançados no app e não no extrato</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {resultado.naoNoExtrato.map((a) => {
                  const aberto = escolhendo?.app === a
                  return (
                    <li key={a.id} className="space-y-2 py-2">
                      <div className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">
                          {formatarDiaMes(a.data)} · {a.loja ?? 'sem loja'} {a.total > 1 ? `(${a.numero}/${a.total})` : ''} · final {a.final}
                          {a.total > 1 ? ` · total ${formatarBRL(a.valorCompraCentavos)}` : ''}
                        </span>
                        <span className="shrink-0 tabular-nums">{formatarBRL(a.valorCentavos)}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          className="btn-secundario py-1 text-xs"
                          disabled={ocupado || !online || !resultado.naoLancados.length}
                          onClick={() => setEscolhendo(aberto ? null : { app: a })}
                        >
                          {aberto ? 'Cancelar vínculo' : 'Vincular a uma linha do extrato'}
                        </button>
                        <button
                          className="btn-secundario py-1 text-xs"
                          disabled={ocupado || !online}
                          onClick={() => navigate(`/despesas/${a.despesaId}`, { state: { retornar: '/conferencia-fatura' } })}
                        >
                          Alterar lançamento
                        </button>
                      </div>
                      {aberto && (
                        <select
                          className="campo py-1 text-sm"
                          defaultValue=""
                          disabled={ocupado}
                          onChange={(e) => {
                            const lanc = resultado.naoLancados[Number(e.target.value)]
                            if (lanc) escolherPar(lanc, a)
                          }}
                        >
                          <option value="" disabled>Escolha a linha do extrato…</option>
                          {resultado.naoLancados.map((l, j) => (
                            <option key={j} value={j}>
                              {formatarDiaMes(l.data)} · {l.descricao} {l.parcela ? `(${l.parcela.numero}/${l.parcela.total})` : ''} · final {l.final} · {formatarBRL(l.valorCentavos)}
                            </option>
                          ))}
                        </select>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
      {logQ.data && logQ.data.length > 0 && (
        <details className="cartao text-sm">
          <summary className="cursor-pointer font-semibold">Histórico de processamentos ({logQ.data.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {logQ.data.map((p) => (
              <li key={p.id} className="space-y-0.5 py-1.5 text-xs text-slate-600">
                <div className="font-medium text-slate-800">
                  {p.nome_arquivo} · {new Date(p.criado_em).toLocaleString('pt-BR')}
                </div>
                <div>
                  fatura {p.mes_fatura ? rotuloMesFatura(p.mes_fatura) : '—'}, vence {p.mes_vencimento ? rotuloMesFatura(p.mes_vencimento) : '—'} · {p.linhas} linhas ·{' '}
                  {p.conferidos} conferem · {p.nao_lancados} no extrato não lançadas · {p.nao_no_extrato} lançadas não no extrato · {p.ignorados} ignoradas
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
