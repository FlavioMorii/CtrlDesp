import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import {
  agruparVinculos,
  alertasVencimento,
  buscarLogConferencias,
  buscarUltimoArquivoConferencia,
  salvarArquivoConferencia,
  registrarProcessamento,
  registrarSituacaoParcelas,
  buscarIgnorados,
  buscarLancamentosApp,
  buscarRecusas,
  buscarVinculos,
  desfazerRecusa,
  recusarPar,
  type RecusaSalva,
  chaveDoExtrato,
  compararFatura,
  comprasDivididas,
  desfazerIgnorado,
  desfazerVinculo,
  divergencias,
  lancamentoParaSugestao,
  limparLogConferencias,
  resumoDoVinculo,
  rotuloApp,
  salvarIgnorado,
  salvarVinculo,
  type FinalCanonico,
  type IgnoradoSalvo,
  type LancamentoApp,
  type ResultadoFatura,
  type VinculoSalvo,
} from '../lib/conferenciaFatura'
import { decodificarArquivo, lerFaturaCsv, type FaturaCsv, type LancamentoFatura } from '../lib/faturaCsv'
import { formatarBRL } from '../lib/dinheiro'
import { ajustarValorParcela } from '../lib/ajusteParcela'
import { associarFinal, contaDoFinal, finaisDaConta } from '../lib/cartoes'
import { aprenderLoja, deveAprender, lojaDoDePara, useDePara } from '../lib/deParaLojas'
import { useEstadoLocal } from '../lib/estadoSessao'
import { db } from '../lib/localdb'
import { dataNoMes, formatarData, formatarDiaMes, hojeISO, parseISO, rotuloMesFatura, rotuloMesLongo, somarMeses, type DataISO } from '../lib/parcelas'
import { useOnline } from '../lib/online'
import { mensagemErro } from '../lib/supabase'
import type { Conta } from '../lib/tipos'
import { useConfirmacao } from '../components/Confirmar'

/** Vínculo escolhido à mão, esperando a confirmação quando os dados divergem. */
interface Pedido {
  lanc: LancamentoFatura
  apps: LancamentoApp[]
  motivos: string[]
}

/** Mesmo dia do mês anterior (padrão para limpar o histórico). */
function umMesAntes(hoje: DataISO): DataISO {
  const h = parseISO(hoje)
  const r = somarMeses(h.a, h.m, -1)
  return dataNoMes(r.a, r.m, h.d)
}

/** Cartões com final cadastrado e a função que leva um final extra ao final principal do cartão. */
function finaisDosCartoes(contas: Conta[]) {
  const cartoes = contas.filter((c) => finaisDaConta(c).length > 0)
  const principal = (c: Conta) => finaisDaConta(c)[0]
  const canon: FinalCanonico = (f) => {
    const c = contaDoFinal(cartoes, f)
    return c ? principal(c) : f
  }
  return { cartoes, principal, canon, todos: new Set(cartoes.flatMap(finaisDaConta)) }
}

/** Confere a fatura do cartão com o CSV exportado pelo banco. */
export default function ConferenciaFatura() {
  const cad = useCadastros()
  const online = useOnline()
  const navigate = useNavigate()
  const { confirmar, dialogo } = useConfirmacao()
  // O último arquivo fica guardado neste aparelho: dá para continuar o tratamento depois, sem importar de novo.
  const [texto, setTexto] = useEstadoLocal<string | null>('conferencia-fatura-csv', null)
  const [nomeArq, setNomeArq] = useEstadoLocal<string>('conferencia-fatura-nome', '')
  const [importadoEm, setImportadoEm] = useEstadoLocal<string | null>('conferencia-fatura-em', null)
  // Id do arquivo guardado no banco que está nesta tela.
  const [arquivoId, setArquivoId] = useEstadoLocal<string | null>('conferencia-fatura-arquivo-id', null)
  const qc = useQueryClient()
  const logQ = useQuery({ queryKey: ['conferencias-log'], queryFn: buscarLogConferencias, enabled: online })
  const dePara = useDePara()
  const fatura: FaturaCsv | null = useMemo(() => (texto ? lerFaturaCsv(texto) : null), [texto])
  const [resultado, setResultado] = useState<ResultadoFatura | null>(null)
  // Vínculos salvos (feitos à mão nesta ou em conferências anteriores).
  const [vinculos, setVinculos] = useState<VinculoSalvo[]>([])
  // Pares automáticos que a pessoa desfez: não casam de novo.
  const [recusas, setRecusas] = useState<RecusaSalva[]>([])
  // Linhas do extrato que a conferência desconsidera (pagamentos não lançados, estornos de teste).
  const [ignorados, setIgnorados] = useState<IgnoradoSalvo[]>([])
  const [escolhendo, setEscolhendo] = useState<{ lanc?: LancamentoFatura; app?: LancamentoApp } | null>(null)
  // Vínculo de uma linha do extrato com vários lançamentos do app (ids das parcelas marcadas).
  const [varios, setVarios] = useState<Set<string> | null>(null)
  const [pedido, setPedido] = useState<Pedido | null>(null)
  // A confirmação fica no topo da lista; ao escolher um lançamento lá embaixo, a tela rola até ela.
  const caixaConfirmacao = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (pedido) caixaConfirmacao.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [pedido])
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [limparAntes, setLimparAntes] = useState<DataISO>(() => umMesAntes(hojeISO()))

  const { cartoes: cartoesCadastrados, canon } = finaisDosCartoes(cad.contas)
  const cartoesCredito = cad.contas.filter((c) => c.ativa && cad.formas.find((f) => f.id === c.forma_pagamento_id)?.tipo === 'credito')

  // Ao voltar de outra tela (ex.: depois de lançar ou alterar uma compra) ou reabrir o app, refaz a conferência com o arquivo guardado.
  // Último arquivo guardado no banco: vale para qualquer aparelho e para qualquer pessoa da família.
  const ultimoArquivo = useQuery({ queryKey: ['conferencia-csv-ultimo'], queryFn: buscarUltimoArquivoConferencia })
  useEffect(() => {
    const u = ultimoArquivo.data
    if (!u || u.id === arquivoId) return
    autoRodou.current = false
    setTexto(u.conteudo)
    setNomeArq(u.nome_arquivo)
    setImportadoEm(u.criado_em)
    setArquivoId(u.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ultimoArquivo.data])
  const autoRodou = useRef(false)
  useEffect(() => {
    if (!autoRodou.current && texto && online && cad.contas.length > 0) {
      autoRodou.current = true
      void comparar()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, online, cad.contas.length])

  function fecharEscolha() {
    setEscolhendo(null)
    setVarios(null)
  }

  async function escolherArquivo(arquivo: File | undefined) {
    setErro(null)
    setAviso(null)
    setResultado(null)
    fecharEscolha()
    setPedido(null)
    if (!arquivo) return
    try {
      const novo = decodificarArquivo(await arquivo.arrayBuffer())
      const f = lerFaturaCsv(novo)
      if (!f.mesFatura) throw new Error('Não encontrei o mês da fatura no arquivo ("Fatura Aberta - Mês/Ano").')
      if (f.lancamentos.length === 0) throw new Error('Não encontrei a lista de lançamentos no arquivo.')
      autoRodou.current = false
      setTexto(novo)
      setNomeArq(arquivo.name)
      setImportadoEm(new Date().toISOString())
      // Guarda no banco para os outros aparelhos e pessoas verem o mesmo arquivo.
      try {
        const salvo = await salvarArquivoConferencia(arquivo.name, novo)
        setArquivoId(salvo.id)
        await qc.invalidateQueries({ queryKey: ['conferencia-csv-ultimo'] })
      } catch (e) {
        setErro(`Arquivo usado nesta tela, mas não foi guardado no banco: ${mensagemErro(e)}`)
      }
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  async function descartarArquivo() {
    if (!(await confirmar('Descartar o arquivo guardado? Para continuar a conferência depois, será preciso importá-lo de novo. Os vínculos e as linhas ignoradas continuam salvos.'))) return
    setTexto(null)
    setNomeArq('')
    setImportadoEm(null)
    setResultado(null)
    fecharEscolha()
    setPedido(null)
  }

  /** Compara o arquivo com o app. As contas podem vir atualizadas (ex.: logo depois de associar um final a um cartão). */
  async function comparar(contasAtuais: Conta[] = cad.contas) {
    if (!fatura?.mesFatura && !fatura?.mesVencimento) return
    setErro(null)
    setOcupado(true)
    try {
      const fc = finaisDosCartoes(contasAtuais)
      const finaisCsv = new Set([...fatura.cartoes.map((c) => c.final), ...fatura.lancamentos.map((l) => l.final)])
      const contas = fc.cartoes.filter((c) => finaisDaConta(c).some((f) => finaisCsv.has(f))).map((c) => ({ id: c.id, final: fc.principal(c) }))
      const mesApp = fatura.mesVencimento ?? fatura.mesFatura!
      const [lancApp, salvos, ign, rec] = await Promise.all([buscarLancamentosApp(mesApp, contas), buscarVinculos(), buscarIgnorados(), buscarRecusas()])
      setVinculos(salvos)
      setIgnorados(ign)
      setRecusas(rec)
      const r = compararFatura(fatura, lancApp, fc.todos, salvos, new Set(ign.map((i) => i.chave_extrato)), fc.canon, rec)
      setResultado(r)
      // Situação de cada parcela (conferida ou não), mostrada na listagem de despesas.
      try {
        await registrarSituacaoParcelas(r)
        await qc.invalidateQueries({ queryKey: ['conferencias-parcelas'] })
      } catch (e) {
        setErro(`Conferência feita, mas a situação das parcelas não foi gravada: ${mensagemErro(e)}`)
      }
      // Log do processamento: quem comparou, quando e o resultado.
      try {
        await registrarProcessamento(nomeArq, fatura, r)
        await qc.invalidateQueries({ queryKey: ['conferencias-log'] })
      } catch (e) {
        setErro(`Conferência feita, mas o log não foi gravado: ${mensagemErro(e)}`)
      }
      fecharEscolha()
      setPedido(null)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  // Grava o vínculo (vale para as próximas conferências) e compara de novo para refletir na tela.
  // Com ajustarValor (só com um lançamento), a parcela do app passa a ter o valor do extrato (a diferença vai para a última parcela).
  async function vincular(lanc: LancamentoFatura, apps: LancamentoApp[], opcoes: { ajustarValor: boolean; divergente: boolean }) {
    setErro(null)
    setOcupado(true)
    try {
      if (opcoes.ajustarValor && apps.length === 1) await ajustarValorParcela(apps[0].despesaId, apps[0].numero, lanc.valorCentavos)
      await salvarVinculo({ chave: chaveDoExtrato(lanc), apps, divergente: opcoes.divergente, resumo: resumoDoVinculo(lanc, apps) })
      // Aprende o nome da loja: na próxima vez, o texto do banco já sugere a loja usada no app.
      const lojas = [...new Set(apps.map((a) => a.loja?.trim()).filter(Boolean))] as string[]
      if (lojas.length === 1 && deveAprender(lanc.descricao, lojas[0])) {
        await aprenderLoja(lanc.descricao, lojas[0]).catch(() => undefined)
        await qc.invalidateQueries({ queryKey: ['de-para-lojas'] })
      }
      fecharEscolha()
      setPedido(null)
      await comparar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  async function executar(acao: () => Promise<unknown>, contas?: () => Promise<Conta[]>) {
    setErro(null)
    setAviso(null)
    setOcupado(true)
    try {
      await acao()
      await comparar(contas ? await contas() : undefined)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const desfazer = (chave: string) => executar(() => desfazerVinculo(chave))
  // Desconsidera a linha do extrato (salva) e compara de novo.
  const ignorar = (l: LancamentoFatura) => executar(() => salvarIgnorado(l))
  const considerarDeNovo = (i: IgnoradoSalvo) => executar(() => desfazerIgnorado(i.id))

  // Final novo (cartão reemitido, virtual): passa a ser do cartão escolhido e a conferência é refeita.
  function associar(final: string, contaId: string) {
    const conta = cad.contas.find((c) => c.id === contaId)
    if (!conta) return
    void executar(
      async () => {
        await associarFinal(conta, final)
        await atualizarCadastros()
        setAviso(`Final ${final} associado ao cartão ${conta.nome}. Ele também vale para as mensagens do banco.`)
      },
      () => db.contas.toArray(),
    )
  }

  // Vincula; se os dados divergirem, pede confirmação antes.
  function escolherPar(lanc: LancamentoFatura, apps: LancamentoApp[]) {
    if (apps.length === 0) return
    const motivos = divergencias(lanc, apps, canon)
    if (motivos.length === 0) void vincular(lanc, apps, { ajustarValor: false, divergente: false })
    else setPedido({ lanc, apps, motivos })
  }

  function criarLancamento(l: LancamentoFatura) {
    const mesApp = (fatura?.mesVencimento ?? fatura?.mesFatura) as string
    const sugestao = lancamentoParaSugestao(l, cartoesCadastrados, mesApp, dePara.data)
    navigate('/', { state: { sugestao, retornar: '/pendencias?aba=fatura' } })
  }

  async function limparHistorico() {
    if (!(await confirmar(`Apagar o histórico de processamentos anteriores a ${formatarData(limparAntes)}? Os vínculos e as linhas ignoradas não são afetados.`))) return
    setErro(null)
    setAviso(null)
    setOcupado(true)
    try {
      const n = await limparLogConferencias(limparAntes)
      await qc.invalidateQueries({ queryKey: ['conferencias-log'] })
      setAviso(n > 0 ? `${n} processamento(s) apagado(s) do histórico.` : 'Nenhum processamento anterior a essa data.')
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const somaConfere = fatura && fatura.subtotalCentavos !== null
    ? fatura.lancamentos.reduce((s, l) => s + l.valorCentavos, 0) === fatura.subtotalCentavos
    : null
  const divididasNoApp = resultado ? comprasDivididas(resultado.naoNoExtrato) : []
  const vinculosAgrupados = agruparVinculos(vinculos)

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {dialogo}
      <h2 className="text-lg font-semibold">Conferência de fatura com o CSV</h2>
      <p className="text-sm text-slate-600">
        Escolha o arquivo CSV da fatura exportado do banco. O app compara cada lançamento com as parcelas da fatura,
        pelo final do cartão e pelo valor. O cartão precisa ter os 4 últimos dígitos cadastrados.
      </p>
      <label className="block text-sm">
        <span className="rotulo">{texto ? 'Importar outro arquivo' : 'Arquivo da fatura'}</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="campo py-1 text-sm"
          onChange={(e) => {
            void escolherArquivo(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {texto && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="min-w-0">
            Último arquivo importado: <strong className="text-slate-800">{nomeArq || 'arquivo sem nome'}</strong>
            {importadoEm && <> · em {new Date(importadoEm).toLocaleString('pt-BR')}</>}
            <span className="block">Fica guardado neste aparelho até importar outro ou descartar.</span>
          </span>
          <button className="btn-secundario py-0.5 text-xs" disabled={ocupado} onClick={descartarArquivo}>Descartar arquivo</button>
        </div>
      )}
      {!online && <p className="text-sm text-slate-500">Sem conexão: a comparação precisa de internet.</p>}
      {erro && <p className="text-red-700">{erro}</p>}
      {aviso && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{aviso}</p>}

      {fatura && (
        <section className="cartao space-y-2 text-sm">
          <p>
            <span className="font-semibold">{fatura.mesFatura ? rotuloMesLongo(fatura.mesFatura) : 'Fatura'}</span> · {fatura.lancamentos.length} lançamentos
            {fatura.subtotalCentavos !== null && (
              <> · subtotal do banco {formatarBRL(fatura.subtotalCentavos)}{somaConfere === false ? ' (não bate com a soma das linhas)' : ''}</>
            )}
          </p>
          <ul className="space-y-0.5 text-slate-600">
            {fatura.cartoes.map((c) => {
              const conta = contaDoFinal(cartoesCadastrados, c.final)
              return (
                <li key={c.final}>
                  Final {c.final}{conta ? ` (${conta.nome})` : ''}{c.valorCentavos !== null ? ` · ${formatarBRL(c.valorCentavos)}` : ''}{c.vencimento ? ` · vence ${formatarData(c.vencimento)}` : ''}
                </li>
              )
            })}
          </ul>
          {alertasVencimento(fatura.cartoes, cad.contas).map((a) => (
            <p key={a} className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{a}</p>
          ))}
          <button className="btn-primario" disabled={ocupado || !online} onClick={() => comparar()}>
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
              {fatura ? `${fatura.lancamentos.length} linha(s) lidas do arquivo · ` : ''}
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
            <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                Cartões sem final cadastrado: <strong>{resultado.finaisSemCadastro.join(', ')}</strong>. Se for um cartão que já existe com outro número
                (cartão reemitido, cartão virtual de uma compra), associe o final ao cartão. Se for um cartão novo, cadastre-o em Formas de pagamento.
              </p>
              {resultado.finaisSemCadastro.map((f) => (
                <label key={f} className="flex flex-wrap items-center gap-2">
                  <span>Final {f} é do cartão</span>
                  <select className="campo w-auto py-1 text-sm" value="" disabled={ocupado || !online} onChange={(e) => e.target.value && associar(f, e.target.value)}>
                    <option value="">escolha…</option>
                    {cartoesCredito.map((c) => (
                      <option key={c.id} value={c.id}>{c.nome}{c.ultimos_digitos ? ` (final ${c.ultimos_digitos})` : ''}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}

          {pedido && (
            <div ref={caixaConfirmacao} className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
              <p className="font-medium text-amber-900">Os dados não batem:</p>
              <ul className="list-disc pl-5 text-amber-900">
                {pedido.motivos.map((m) => <li key={m}>{m}</li>)}
              </ul>
              {pedido.apps.length === 1 && pedido.motivos.some((m) => m.startsWith('valor')) && (
                <p className="text-xs text-amber-900">
                  Ao ajustar, a parcela {pedido.apps[0].numero}/{pedido.apps[0].total} do app passa para {formatarBRL(pedido.lanc.valorCentavos)}.{' '}
                  {pedido.apps[0].numero < pedido.apps[0].total
                    ? `A diferença sai da última parcela (${pedido.apps[0].total}/${pedido.apps[0].total}); o total da compra não muda.`
                    : 'Como é a última parcela, o total da compra muda pela diferença.'}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {pedido.apps.length === 1 && pedido.motivos.some((m) => m.startsWith('valor')) && (
                  <button
                    className="btn-primario py-1 text-sm"
                    disabled={ocupado}
                    onClick={() => vincular(pedido.lanc, pedido.apps, { ajustarValor: true, divergente: pedido.motivos.some((m) => !m.startsWith('valor')) })}
                  >
                    Vincular e ajustar o valor do app
                  </button>
                )}
                <button className="btn-secundario py-1 text-sm" disabled={ocupado} onClick={() => vincular(pedido.lanc, pedido.apps, { ajustarValor: false, divergente: true })}>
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

          {vinculosAgrupados.length > 0 && (
            <details className="cartao text-sm">
              <summary className="cursor-pointer font-semibold">Vínculos salvos ({vinculosAgrupados.length})</summary>
              <ul className="mt-2 divide-y divide-slate-100">
                {vinculosAgrupados.map((v) => (
                  <li key={v.chave} className="flex items-start justify-between gap-2 py-1.5">
                    <span className="min-w-0 text-xs text-slate-600">
                      {v.resumo}
                      {v.parcelas > 1 && <span className="ml-1 text-slate-500">({v.parcelas} lançamentos)</span>}
                      {v.divergente && <span className="ml-1 text-amber-700">(valor/dados diferentes, confirmado)</span>}
                    </span>
                    <button className="btn-secundario shrink-0 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => desfazer(v.chave)}>Desfazer</button>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {resultado.pares.length > 0 && (
            <details className="cartao text-sm">
              <summary className="cursor-pointer font-semibold">Conferidos ({resultado.pares.length})</summary>
              <p className="mt-1 text-xs text-slate-500">Cada linha do extrato e o lançamento do app com que ela casou. Se um par estiver errado, altere o lançamento do app ou desfaça o vínculo.</p>
              <ul className="mt-2 divide-y divide-slate-100">
                {resultado.pares.map(({ linha: l, apps, vinculo }, i) => (
                  <li key={i} className="py-1.5 text-xs">
                    <span className="block text-slate-700">
                      {formatarDiaMes(l.data)} · {l.descricao} {l.parcela ? `(${l.parcela.numero}/${l.parcela.total})` : ''} · final {l.final} · {formatarBRL(l.valorCentavos)}
                    </span>
                    <span className="block text-slate-500">
                      ↔ {apps.map((a) => `${formatarDiaMes(a.data)} ${rotuloApp(a)}`).join(' + ')}
                      {vinculo && <span className="ml-1 text-marca-800">(vínculo salvo)</span>}
                      {!vinculo && (
                        <button className="ml-2 underline text-red-700" disabled={ocupado || !online} onClick={() => executar(() => recusarPar(l, apps))}>
                          não é este par: desfazer
                        </button>
                      )}
                      {apps.length === 1 && (
                        <button
                          className="ml-2 underline"
                          disabled={!online}
                          onClick={() => navigate(`/despesas/${apps[0].despesaId}`, { state: { retornar: '/pendencias?aba=fatura' } })}
                        >
                          abrir
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {recusas.length > 0 && (
            <details className="cartao text-sm">
              <summary className="cursor-pointer font-semibold">Pares desfeitos ({recusas.length})</summary>
              <p className="mt-1 text-xs text-slate-500">Estes pares automáticos foram desfeitos e não casam de novo. Vincule a linha à parcela certa, ou remova a recusa.</p>
              <ul className="mt-2 divide-y divide-slate-100">
                {recusas.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-2 py-1.5">
                    <span className="min-w-0 text-xs text-slate-600">{r.resumo}</span>
                    <button className="btn-secundario shrink-0 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => executar(() => desfazerRecusa(r.id))}>
                      Remover recusa
                    </button>
                  </li>
                ))}
              </ul>
            </details>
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
                          onClick={() => {
                            setVarios(null)
                            setEscolhendo(aberto ? null : { app: a })
                          }}
                        >
                          {aberto ? 'Cancelar vínculo' : 'Vincular a uma linha do extrato'}
                        </button>
                        <button
                          className="btn-secundario py-1 text-xs"
                          disabled={ocupado || !online}
                          onClick={() => navigate(`/despesas/${a.despesaId}`, { state: { retornar: '/pendencias?aba=fatura' } })}
                        >
                          Alterar lançamento
                        </button>
                      </div>
                      {aberto && (
                        <select
                          className="campo py-1 text-sm"
                          value=""
                          disabled={ocupado}
                          onChange={(e) => {
                            const lanc = resultado.naoLancados[Number(e.target.value)]
                            if (lanc) escolherPar(lanc, [a])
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

          {resultado.naoLancados.length > 0 && (
            <div className="cartao space-y-1">
              <h3 className="font-semibold">No extrato e não lançados no app</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {resultado.naoLancados.map((l, i) => {
                  const aberto = escolhendo?.lanc === l
                  const sug = resultado.sugestoes.find((x) => x.linha === l)
                  const dividida = resultado.sugestoesDivididas.find((x) => x.linha === l)
                  const lojaApp = lojaDoDePara(dePara.data, l.descricao)
                  const marcados = aberto && varios ? resultado.naoNoExtrato.filter((a) => varios.has(a.id)) : []
                  const somaMarcados = marcados.reduce((s, a) => s + a.valorCentavos, 0)
                  return (
                    <li key={i} className="space-y-2 py-2">
                      <div className="flex justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block truncate">
                            {formatarDiaMes(l.data)} · {l.descricao} {l.parcela ? `(${l.parcela.numero}/${l.parcela.total})` : ''} · final {l.final}
                            {l.parcela && l.parcela.total > 1 ? ` · total estimado ${formatarBRL(l.valorCentavos * l.parcela.total)}` : ''}
                          </span>
                          {lojaApp && <span className="block truncate text-xs text-slate-500">no app costuma ser: {lojaApp}</span>}
                        </span>
                        <span className="shrink-0 tabular-nums">{formatarBRL(l.valorCentavos)}</span>
                      </div>
                      {sug && (
                        <div className="rounded bg-amber-50 p-2 text-xs text-amber-900">
                          No app parece ser a parcela {sug.app.numero}/{sug.app.total}, de {formatarBRL(sug.app.valorCentavos)}.{' '}
                          <button className="underline" disabled={ocupado || !online} onClick={() => escolherPar(l, [sug.app])}>
                            Vincular a esta
                          </button>
                        </div>
                      )}
                      {dividida && (
                        <div className="rounded bg-amber-50 p-2 text-xs text-amber-900">
                          No app parece ser uma compra dividida em {dividida.apps.length} lançamentos: {dividida.apps.map(rotuloApp).join(' + ')}.{' '}
                          <button className="underline" disabled={ocupado || !online} onClick={() => escolherPar(l, dividida.apps)}>
                            Vincular aos {dividida.apps.length}
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          className="btn-secundario py-1 text-xs"
                          disabled={ocupado || !online || !resultado.naoNoExtrato.length}
                          onClick={() => {
                            setVarios(null)
                            setEscolhendo(aberto ? null : { lanc: l })
                          }}
                        >
                          {aberto ? 'Cancelar vínculo' : 'Vincular a lançamento(s) do app'}
                        </button>
                        <button className="btn-primario py-1 text-xs" onClick={() => criarLancamento(l)}>Criar lançamento</button>
                        <button className="btn-secundario py-1 text-xs" disabled={ocupado || !online} onClick={() => ignorar(l)}>Ignorar esta linha</button>
                      </div>
                      {aberto && !varios && (
                        <select
                          className="campo py-1 text-sm"
                          value=""
                          disabled={ocupado}
                          onChange={(e) => {
                            const [tipo, n] = e.target.value.split(':')
                            if (tipo === 'varios') setVarios(new Set())
                            else if (tipo === 'g') escolherPar(l, divididasNoApp[Number(n)] ?? [])
                            else {
                              const app = resultado.naoNoExtrato[Number(n)]
                              if (app) escolherPar(l, [app])
                            }
                          }}
                        >
                          <option value="" disabled>Escolha o lançamento do app…</option>
                          {resultado.naoNoExtrato.map((a, j) => (
                            <option key={a.id} value={`a:${j}`}>
                              {formatarDiaMes(a.data)} · {a.loja ?? 'sem loja'} {a.total > 1 ? `(${a.numero}/${a.total}) · total ${formatarBRL(a.valorCompraCentavos)}` : ''} · final {a.final} · {formatarBRL(a.valorCentavos)}
                            </option>
                          ))}
                          {divididasNoApp.length > 0 && (
                            <optgroup label="Compras divididas (vincula todas as partes)">
                              {divididasNoApp.map((g, j) => (
                                <option key={g.map((a) => a.id).join()} value={`g:${j}`}>
                                  {formatarDiaMes(g[0].data)} · {g.map((a) => a.loja ?? 'sem loja').join(' + ')} · {g.length} partes · {formatarBRL(g.reduce((s, a) => s + a.valorCentavos, 0))}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          <option value="varios">Escolher vários lançamentos…</option>
                        </select>
                      )}
                      {aberto && varios && (
                        <div className="space-y-2 rounded-lg border border-slate-200 p-2">
                          <p className="text-xs text-slate-600">Marque os lançamentos do app que juntos formam esta linha do extrato.</p>
                          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
                            {resultado.naoNoExtrato.map((a) => (
                              <li key={a.id}>
                                <label className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={varios.has(a.id)}
                                    onChange={(e) => {
                                      const n = new Set(varios)
                                      if (e.target.checked) n.add(a.id)
                                      else n.delete(a.id)
                                      setVarios(n)
                                    }}
                                  />
                                  <span className="min-w-0 flex-1 truncate">
                                    {formatarDiaMes(a.data)} · {a.loja ?? 'sem loja'} {a.total > 1 ? `(${a.numero}/${a.total})` : ''} · final {a.final}
                                  </span>
                                  <span className="shrink-0 tabular-nums">{formatarBRL(a.valorCentavos)}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                          <p className={`text-xs ${somaMarcados === l.valorCentavos ? 'text-emerald-700' : 'text-slate-600'}`}>
                            {marcados.length} marcado(s) · soma {formatarBRL(somaMarcados)} · extrato {formatarBRL(l.valorCentavos)}
                            {marcados.length > 0 && somaMarcados === l.valorCentavos && ' ✓'}
                          </p>
                          <div className="flex gap-2">
                            <button className="btn-primario py-1 text-xs" disabled={ocupado || marcados.length === 0} onClick={() => escolherPar(l, marcados)}>
                              Vincular marcados
                            </button>
                            <button className="btn-secundario py-1 text-xs" onClick={() => setVarios(null)}>Voltar à lista</button>
                          </div>
                        </div>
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
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 text-xs">
            <span>Apagar processamentos anteriores a</span>
            <input type="date" className="campo w-auto py-1 text-sm" aria-label="Apagar processamentos anteriores a" value={limparAntes} onChange={(e) => setLimparAntes(e.target.value)} />
            <button className="btn-secundario py-1 text-xs" disabled={ocupado || !online || !limparAntes} onClick={limparHistorico}>Limpar histórico</button>
          </div>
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
