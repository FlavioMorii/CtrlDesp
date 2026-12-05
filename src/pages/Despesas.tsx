import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import RecorrentesPendentes from '../components/RecorrentesPendentes'
import PendentesLista from '../components/PendentesLista'
import { pendentesDoMes, useRecorrentes, valorDoMes } from '../lib/recorrentes'
import { useLocation, useNavigate } from 'react-router-dom'
import { useCadastros } from '../lib/cadastros'
import { useEstadoSessao } from '../lib/estadoSessao'
import { buscarParcelasDoMes, intervaloDoMes, mesVizinho, valorConsiderado, type FiltroValor, type LinhaParcela, type Visao } from '../lib/consultas'
import { contemTermos } from '../lib/busca'
import { baixarCsv, buscarDespesasParaExportar, buscarDespesasPorIds, montarCsv, type NomesExport } from '../lib/exportar'
import { definirOcultarTerceiros, ocultarTerceiros } from '../lib/prefs'
import { cartaoConfig } from '../lib/despesa'
import { buscarSituacaoParcelas } from '../lib/conferenciaFatura'
import { formatarBRL } from '../lib/dinheiro'
import { unirPartesDaCompra } from '../lib/compras'
import { useOnline } from '../lib/online'
import { estaNaMargem, formatarData, formatarDiaMes, hojeISO, primeiroDiaDoMes, rotuloMesFatura, rotuloMesLongo } from '../lib/parcelas'
import { mensagemErro, supabase } from '../lib/supabase'
import { useConfirmacao } from '../components/Confirmar'
import type { DespesaServidor } from '../lib/tipos'

interface Filtros {
  responsavelId: string
  usuarioId: string
  contaId: string
  forma: string
  grupoId: string
  subgrupoId: string
  loja: string
  busca: string
  proximas: boolean
  evento: string
}
const FILTROS_VAZIOS: Filtros = { responsavelId: '', usuarioId: '', contaId: '', forma: '', grupoId: '', subgrupoId: '', loja: '', busca: '', proximas: false, evento: '' }

export default function Despesas() {
  const cad = useCadastros()
  const online = useOnline()
  const navigate = useNavigate()
  // Vindo do aviso de pendentes da tela de Lançar: a lista de pendentes fica no topo.
  const verPendentes = !!(useLocation().state as { verPendentes?: boolean } | null)?.verPendentes
  useEffect(() => {
    if (verPendentes) window.scrollTo({ top: 0 })
  }, [verPendentes])
  const qc = useQueryClient()
  const [erroExclusao, setErroExclusao] = useState<string | null>(null)
  const [exportando, setExportando] = useState(false)
  const [menuAberto, setMenuAberto] = useState(false)
  const { confirmar, dialogo } = useConfirmacao()
  const recorrentes = useRecorrentes()
  const [erroExportar, setErroExportar] = useState<string | null>(null)
  // Guardados na sessão: voltar da edição mantém mês, visão e filtros.
  const [mes, setMes] = useEstadoSessao('despesas.mes', () => primeiroDiaDoMes(hojeISO()))
  const [visao, setVisao] = useEstadoSessao<Visao>('despesas.visao', 'competencia')
  const [soma, setSoma] = useEstadoSessao<FiltroValor['soma']>('despesas.soma', 'meus')
  const [filtros, setFiltros] = useEstadoSessao<Filtros>('despesas.filtros', FILTROS_VAZIOS)
  const [mostrarFiltros, setMostrarFiltros] = useEstadoSessao('despesas.mostrarFiltros', false)
  const [ocultarTerc, setOcultarTerc] = useState(ocultarTerceiros)
  const [agruparFaturas, setAgruparFaturas] = useEstadoSessao<'cartao' | 'titular'>('despesas.faturas', 'cartao')

  const q = useQuery({ queryKey: ['parcelas', visao, mes], queryFn: () => buscarParcelasDoMes(visao, mes) })
  // Situação das parcelas de cartão na conferência de fatura (conferida ou não), pelos meses de fatura da lista.
  const mesesFatura = useMemo(() => [...new Set((q.data ?? []).map((p) => p.mes_fatura).filter(Boolean) as string[])].sort(), [q.data])
  const situacaoQ = useQuery({
    queryKey: ['conferencias-parcelas', mesesFatura],
    queryFn: () => buscarSituacaoParcelas(mesesFatura),
    enabled: online && mesesFatura.length > 0,
  })

  const tipos = useMemo(() => new Map(cad.responsaveis.map((r) => [r.id, r.tipo])), [cad.responsaveis])
  const nomeResp = (id: string) => cad.responsaveis.find((r) => r.id === id)?.nome ?? '?'
  const nomeForma = (id: string) => cad.formas.find((f) => f.id === id)?.nome ?? ''
  const nomeConta = (id: string | null) => cad.contas.find((c) => c.id === id)?.nome ?? ''
  const nomeGrupo = (id: string) => cad.grupos.find((g) => g.id === id)?.nome ?? ''
  const nomeSub = (id: string) => cad.subgrupos.find((s) => s.id === id)?.nome ?? ''
  const nomeEvento = (id: string | null) => cad.eventos.find((e) => e.id === id)?.nome ?? ''
  // Transferências (ex.: recarga de tag) não são gasto: ficam fora dos totais.
  const contaComoGasto = (p: LinhaParcela) => cad.grupos.find((g) => g.id === p.despesa.grupo_id)?.conta_como_gasto !== false
  const filtroValor: FiltroValor = { soma, responsavelId: filtros.responsavelId || null }

  const proxima = (p: LinhaParcela) => {
    if (!p.mes_fatura) return false // só compras no crédito têm fatura
    const cfg = cartaoConfig(cad.contas.find((c) => c.id === p.despesa.conta_id))
    return !!cfg && estaNaMargem(p.despesa.data, cfg)
  }

  const linhas = useMemo(() => {
    const d = (p: LinhaParcela) => p.despesa
    return (q.data ?? []).filter(
      (p) =>
        (!filtros.usuarioId || d(p).usuario_id === filtros.usuarioId) &&
        (!filtros.contaId || d(p).conta_id === filtros.contaId) &&
        (!filtros.forma || d(p).forma_pagamento_id === filtros.forma) &&
        (!filtros.grupoId || d(p).grupo_id === filtros.grupoId) &&
        (!filtros.subgrupoId || d(p).subgrupo_id === filtros.subgrupoId) &&
        (!filtros.loja || d(p).loja === filtros.loja) &&
        (!filtros.evento || d(p).evento_id === filtros.evento) &&
        (!filtros.busca || contemTermos(d(p).descricao, filtros.busca)) &&
        (!filtros.responsavelId || p.parcela_rateios.some((r) => r.responsavel_id === filtros.responsavelId)) &&
        (!filtros.proximas || proxima(p)),
    )
  }, [q.data, filtros, cad.contas]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = linhas.filter(contaComoGasto).reduce((s, p) => s + valorConsiderado(p, filtroValor, tipos), 0)
  const filtrosAtivos = Object.entries(filtros).filter(([, v]) => v).length

  // ---- Competência: uma linha por despesa ----
  const porDespesa = useMemo(() => {
    const m = new Map<string, LinhaParcela[]>()
    for (const p of linhas) m.set(p.despesa.id, [...(m.get(p.despesa.id) ?? []), p])
    return unirPartesDaCompra([...m.values()]).sort((a, b) => b[0].despesa.data.localeCompare(a[0].despesa.data) || b[0].despesa.criado_em.localeCompare(a[0].despesa.criado_em))
  }, [linhas])

  // ---- Desembolso: faturas (crédito) e demais pagamentos ----
  // "Por cartão": uma fatura por cartão. "Por titular": o titular e os adicionais numa fatura só.
  const titularDe = (contaId: string | null) => cad.contas.find((c) => c.id === contaId)?.titular_id ?? contaId
  const faturas = useMemo(() => {
    const m = new Map<string, LinhaParcela[]>()
    for (const p of linhas.filter((x) => x.mes_fatura)) {
      const conta = p.despesa.conta_id
      const titularId = agruparFaturas === 'titular' ? (cad.contas.find((c) => c.id === conta)?.titular_id ?? conta) : conta
      const k = `${titularId}|${p.mes_fatura}`
      m.set(k, [...(m.get(k) ?? []), p])
    }
    return [...m.entries()].map(([k, ps]) => ({ chave: k, parcelas: ps.sort((a, b) => b.despesa.data.localeCompare(a.despesa.data)) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linhas, agruparFaturas, cad.contas])
  const outros = linhas.filter((p) => !p.mes_fatura)

  // Exporta para planilha (CSV) as despesas que aparecem na lista filtrada, com os mesmos nomes da tela.
  async function exportarFiltrados() {
    setExportando(true)
    setErroExportar(null)
    try {
      const ids = [...new Set(linhas.map((p) => p.despesa.id))]
      const dados = await buscarDespesasPorIds(ids)
      const nomes: NomesExport = {
        grupo: nomeGrupo,
        subgrupo: nomeSub,
        forma: nomeForma,
        conta: nomeConta,
        responsavel: nomeResp,
        lancadoPor: (id) => cad.perfis.find((p) => p.id === id)?.nome ?? '?',
      }
      baixarCsv(`despesas-filtradas-${hojeISO()}.csv`, montarCsv(dados, nomes))
    } catch (e) {
      setErroExportar(mensagemErro(e))
    } finally {
      setExportando(false)
    }
  }

  // Exporta para planilha (CSV) o mês exibido ou todo o histórico, com os mesmos nomes da tela.
  async function exportar(todo: boolean) {
    setExportando(true)
    setErroExportar(null)
    try {
      const { ini, fim } = todo ? { ini: null, fim: null } : intervaloDoMes(mes)
      const dados = await buscarDespesasParaExportar(ini, fim)
      const nomes: NomesExport = {
        grupo: nomeGrupo,
        subgrupo: nomeSub,
        forma: nomeForma,
        conta: nomeConta,
        responsavel: nomeResp,
        lancadoPor: (id) => cad.perfis.find((p) => p.id === id)?.nome ?? '?',
      }
      baixarCsv(todo ? 'despesas-historico.csv' : `despesas-${mes.slice(0, 7)}.csv`, montarCsv(dados, nomes))
    } catch (e) {
      setErroExportar(mensagemErro(e))
    } finally {
      setExportando(false)
    }
  }

  // Exclui a despesa inteira (todas as parcelas), com a mesma regra da tela de edição: exige conexão.
  async function excluirDespesa(d: DespesaServidor, junto: DespesaServidor[] = []) {
    const titulo = d.loja || nomeSub(d.subgrupo_id)
    const aviso = junto.length > 0 ? ' A outra parte da compra (ex.: vale) também será excluída.' : ''
    if (!(await confirmar(`Excluir "${titulo}" de ${formatarData(d.data)} (${formatarBRL(Number(d.valor_centavos))})? Todas as parcelas serão removidas.${aviso}`))) return
    setErroExclusao(null)
    for (const x of [d, ...junto]) {
      const { error } = await supabase.rpc('excluir_despesa', { p_id: x.id, p_atualizado_em: x.atualizado_em })
      if (error) {
        setErroExclusao(mensagemErro(error))
        break
      }
    }
    await qc.invalidateQueries({ queryKey: ['parcelas'] })
  }

  const linha = (grupo: LinhaParcela[], chave: string) => {
    const p0 = grupo[0]
    // Partes da mesma compra (ex.: cartão + vale) saem numa linha só; a principal é a do cartão.
    const despesas = [...new Map(grupo.map((p) => [p.despesa.id, p.despesa])).values()]
    const d = despesas.find((x) => x.conta_id) ?? despesas[0]
    const outras = despesas.filter((x) => x.id !== d.id)
    const valorDe = (x: DespesaServidor) => grupo.filter((p) => p.despesa.id === x.id).reduce((s, p) => s + valorConsiderado(p, filtroValor, tipos), 0)
    const valorCompra = despesas.reduce((s, x) => s + Number(x.valor_centavos), 0)
    const valor = grupo.reduce((s, p) => s + valorConsiderado(p, filtroValor, tipos), 0)
    const cheio = grupo.reduce((s, p) => s + p.valor_centavos, 0)
    const terceiros = grupo.flatMap((p) => p.parcela_rateios).some((r) => tipos.get(r.responsavel_id) === 'terceiro')
    const parcelaTxt = d.qtd_parcelas > 1 ? (visao === 'competencia' ? `${d.qtd_parcelas}x` : `${p0.numero}/${d.qtd_parcelas}`) : ''
    // "Meus gastos" com a despesa 100% de terceiros: a linha fica esmaecida, como desabilitada.
    const soTerceiros = soma === 'meus' && valor === 0 && cheio > 0
    // Cartão: se a parcela entrou numa conferência de fatura, mostra se foi encontrada no extrato (undefined = ainda não conferida).
    const pCartao = grupo.find((p) => p.despesa.id === d.id && p.mes_fatura)
    const conferida = pCartao ? situacaoQ.data?.get(`${d.id}|${pCartao.numero}`) : undefined
    // Ocultar terceiros (em Meus gastos): some a linha que é só de terceiros.
    if (ocultarTerc && soTerceiros) return null
    return (
      <div key={chave} className="flex items-stretch">
      <button onClick={() => navigate(`/despesas/${d.id}`)} className={`flex min-w-0 flex-1 items-start gap-3 px-3 py-2 text-left hover:bg-slate-50 ${soTerceiros ? 'bg-slate-50/70' : ''}`}>
        <span className="w-11 shrink-0 pt-0.5 text-xs text-slate-500">{formatarDiaMes(d.data)}</span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-medium ${soTerceiros ? 'text-slate-400' : ''}`}>
            {d.loja || nomeSub(d.subgrupo_id)}
            {d.fatura_alterada_manual && <span className="ml-1 text-xs text-slate-500" title="Fatura alterada manualmente">✎</span>}
            {proxima(p0) && <span className="ml-1 text-xs text-orange-600" title="Próxima ao fechamento">⚠</span>}
            {terceiros && <span className="ml-1 text-xs text-sky-700" title="Dividida com terceiros">⇆</span>}
            {!contaComoGasto(p0) && (
              <span className="ml-1 rounded bg-violet-50 px-1 text-[10px] font-normal text-violet-800" title="Transferência: fica na fatura, mas não entra nos gastos do mês">↪ transferência</span>
            )}
            {conferida === true && (
              <span className="ml-1 rounded bg-emerald-50 px-1 text-[10px] font-normal text-emerald-700" title="Encontrada no extrato na conferência de fatura">✓ conferida</span>
            )}
            {conferida === false && (
              <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] font-normal text-amber-800" title="A fatura foi conferida e esta parcela não está no extrato do banco">✗ não conferida</span>
            )}
          </span>
          {outras.length > 0 && (
            <span className="block truncate text-xs text-slate-500">
              {[d, ...outras].map((x) => `${nomeForma(x.forma_pagamento_id)} ${formatarBRL(valorDe(x))}`).join(' + ')}
            </span>
          )}
          <span className="block truncate text-xs text-slate-500">
            {nomeGrupo(d.grupo_id)} › {nomeSub(d.subgrupo_id)} · {nomeForma(d.forma_pagamento_id)}
            {d.conta_id ? ` · ${nomeConta(d.conta_id)}` : ''}
            {d.conta_destino_id ? ` → ${nomeConta(d.conta_destino_id)}` : ''}
            {d.descricao ? ` · ${d.descricao}` : ''}
            {d.evento_id ? ` · evento: ${nomeEvento(d.evento_id)}` : ''}
          </span>
        </span>
        {/* Valor à direita com largura limitada: o texto longo quebra linha em vez de empurrar a descrição para fora. */}
        <span className="max-w-[50%] min-w-0 shrink text-right">
          {soTerceiros ? (
            <>
              <span className="block font-semibold tabular-nums text-slate-400">{formatarBRL(valor)}</span>
              <span className="block text-xs text-slate-400">só terceiros</span>
            </>
          ) : (
            <span className="block font-semibold tabular-nums">{formatarBRL(valor)}</span>
          )}
          {(valor !== cheio || parcelaTxt) && (
            <span className={`block text-xs ${soma === 'meus' && valor !== cheio ? 'text-slate-400' : 'text-slate-500'}`}>
              {parcelaTxt}
              {d.qtd_parcelas > 1 ? ` · compra ${formatarBRL(valorCompra)}` : ''}
              {valor !== cheio && soma === 'meus' && !ocultarTerc ? ` · terceiros ${formatarBRL(cheio - valor)}` : ''}
              {valor !== cheio && soma !== 'meus' ? ` de ${formatarBRL(cheio)}` : ''}
            </span>
          )}
        </span>
      </button>
        <button
          type="button"
          onClick={() => excluirDespesa(d, outras)}
          disabled={!online}
          className="px-3 text-lg text-red-600 hover:bg-red-50 disabled:opacity-30"
          title={online ? 'Excluir despesa' : 'Excluir exige conexão'}
          aria-label="Excluir despesa"
        >
          🗑
        </button>
      </div>
    )
  }

  const opcoesResp = cad.responsaveis
  const set = (p: Partial<Filtros>) => setFiltros((f) => ({ ...f, ...p }))

  const pendentesRec = pendentesDoMes(recorrentes.data?.recorrentes ?? [], recorrentes.data?.resolvidos ?? [], mes)
  // Previsto do mês: as recorrentes ainda não confirmadas, com o valor ajustado do mês (ou o do cadastro).
  const previstoRec = pendentesRec.reduce(
    (s, r) => s + valorDoMes(r, mes, recorrentes.data?.ajustes ?? [], recorrentes.data?.resolvidos ?? []),
    0,
  )
  return (
    <div className="space-y-3">
      {dialogo}
      <PendentesLista />
      <div className="flex items-center justify-between">
        <button className="btn-secundario px-3" onClick={() => setMes(mesVizinho(mes, -1))} aria-label="Mês anterior">‹</button>
        <span className="flex items-center gap-2">
          <span className="font-semibold capitalize">{rotuloMesLongo(mes)}</span>
          {mes !== primeiroDiaDoMes(hojeISO()) && (
            <button className="chip chip-off py-0.5 text-xs" onClick={() => setMes(primeiroDiaDoMes(hojeISO()))}>Mês atual</button>
          )}
        </span>
        <button className="btn-secundario px-3" onClick={() => setMes(mesVizinho(mes, 1))} aria-label="Próximo mês">›</button>
      </div>

      <div className="rounded-xl bg-marca-700 px-3 py-2.5 text-white shadow-sm">
        <div className="flex items-baseline justify-between gap-2 text-sm opacity-90">
          <span>Total {soma === 'meus' ? 'meus gastos' : 'valor cheio'}</span>
          <span className="capitalize">{rotuloMesLongo(mes)}</span>
        </div>
        <div className="mt-0.5 text-2xl font-bold tabular-nums">{formatarBRL(total)}</div>
        {filtrosAtivos === 0 && previstoRec > 0 && (
          <div className="mt-0.5 text-xs opacity-90">
            Previsto com {pendentesRec.length} recorrente(s) ainda não confirmada(s): {formatarBRL(total + previstoRec)}
          </div>
        )}
        {filtros.responsavelId && <div className="mt-1 text-xs opacity-90">Responsável: {nomeResp(filtros.responsavelId)}</div>}
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm">
          {(['competencia', 'desembolso'] as const).map((v) => (
            <button key={v} onClick={() => setVisao(v)} className={`px-2 py-1 text-xs ${visao === v ? 'bg-marca-700 text-white' : 'bg-white'}`}>
              {v === 'competencia' ? 'Competência' : 'Desembolso'}
            </button>
          ))}
        </div>
        <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm">
          {(['meus', 'cheio'] as const).map((v) => (
            <button key={v} onClick={() => setSoma(v)} className={`px-2 py-1 text-xs ${soma === v ? 'bg-marca-700 text-white' : 'bg-white'}`}>
              {v === 'meus' ? 'Meus gastos' : 'Valor cheio'}
            </button>
          ))}
        </div>
        {soma === 'meus' && (
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={ocultarTerc} onChange={(e) => { setOcultarTerc(e.target.checked); definirOcultarTerceiros(e.target.checked) }} />
            Ocultar terceiros
          </label>
        )}
        <button className={`chip text-xs py-1 ${filtrosAtivos ? 'chip-on' : 'chip-off'}`} onClick={() => setMostrarFiltros((x) => !x)}>
          Filtros{filtrosAtivos ? ` (${filtrosAtivos})` : ''}
        </button>
        <div className="relative ml-auto">
          <button className="chip chip-off text-xs py-1" onClick={() => setMenuAberto((x) => !x)} aria-haspopup="menu" aria-expanded={menuAberto}>
            ⋯ Mais
          </button>
          {menuAberto && (
            <div role="menu" className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white text-sm shadow-lg">
              {[
                { rotulo: 'Buscar no histórico', acao: () => navigate('/buscar') },
                { rotulo: 'Gráficos', acao: () => navigate('/graficos') },
                { rotulo: 'Exportar mês (CSV)', acao: () => exportar(false), desabilitado: !online || exportando },
                { rotulo: 'Exportar tudo (CSV)', acao: () => exportar(true), desabilitado: !online || exportando },
                { rotulo: 'Exportar lista filtrada (CSV)', acao: () => exportarFiltrados(), desabilitado: !online || exportando || linhas.length === 0 },
              ].map((item) => (
                <button key={item.rotulo} role="menuitem" disabled={item.desabilitado} onClick={() => { setMenuAberto(false); void item.acao() }} className="block w-full px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-40">
                  {item.rotulo}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {mostrarFiltros && (
        <div className="cartao grid gap-2 sm:grid-cols-3">
          <select className="campo" value={filtros.responsavelId} onChange={(e) => set({ responsavelId: e.target.value })}>
            <option value="">Responsável: todos</option>
            {opcoesResp.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
          </select>
          <select className="campo" value={filtros.usuarioId} onChange={(e) => set({ usuarioId: e.target.value })}>
            <option value="">Quem lançou: todos</option>
            {cad.perfis.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
          <select className="campo" value={filtros.forma} onChange={(e) => set({ forma: e.target.value, contaId: '' })}>
            <option value="">Forma: todas</option>
            {cad.formas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select>
          <select className="campo" value={filtros.contaId} onChange={(e) => set({ contaId: e.target.value })}>
            <option value="">Conta: todas</option>
            {cad.contas
              .filter((c) => !filtros.forma || c.forma_pagamento_id === filtros.forma)
              .map((c) => <option key={c.id} value={c.id}>{c.nome}{filtros.forma ? '' : ` (${nomeForma(c.forma_pagamento_id)})`}</option>)}
          </select>
          <select className="campo" value={filtros.grupoId} onChange={(e) => set({ grupoId: e.target.value, subgrupoId: '' })}>
            <option value="">Grupo: todos</option>
            {cad.grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
          <select className="campo" value={filtros.subgrupoId} onChange={(e) => set({ subgrupoId: e.target.value })} disabled={!filtros.grupoId}>
            <option value="">Subgrupo: todos</option>
            {cad.subgrupos.filter((s) => s.grupo_id === filtros.grupoId).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
          <select className="campo" value={filtros.evento} onChange={(e) => set({ evento: e.target.value })}>
            <option value="">Evento: todos</option>
            {cad.eventos.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
          <select className="campo" value={filtros.loja} onChange={(e) => set({ loja: e.target.value })}>
            <option value="">Loja: todas</option>
            {cad.lojas.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <input
            className="campo sm:col-span-2"
            placeholder="Buscar na descrição (ex.: ração gato)"
            value={filtros.busca}
            onChange={(e) => set({ busca: e.target.value })}
            aria-label="Buscar na descrição"
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={filtros.proximas} onChange={(e) => set({ proximas: e.target.checked })} />
            Próximas ao fechamento
          </label>
          {filtrosAtivos > 0 && <button className="btn-secundario text-sm" onClick={() => setFiltros(FILTROS_VAZIOS)}>Limpar filtros</button>}
        </div>
      )}

      {pendentesRec.length > 0 && (
        <RecorrentesPendentes
          mes={mes}
          hoje={hojeISO()}
          pendentes={pendentesRec}
          resolvidos={recorrentes.data?.resolvidos ?? []}
          ajustes={recorrentes.data?.ajustes ?? []}
          ctx={{ formas: cad.formas, contas: cad.contas }}
          padraoId={cad.perfil?.responsavel_padrao_id ?? null}
          online={online}
        />
      )}

      {erroExclusao && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{erroExclusao}</p>}
      {erroExportar && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{erroExportar}</p>}
      {!online && <p className="text-sm text-slate-500">Sem conexão: a listagem precisa de internet.</p>}
      {q.isLoading && <p className="text-slate-500">Carregando…</p>}
      {q.error && <p className="text-red-700">{mensagemErro(q.error)}</p>}
      {q.data && linhas.length === 0 && <p className="text-center text-slate-500">Nenhuma despesa neste mês.</p>}

      {visao === 'competencia' && porDespesa.length > 0 && (
        <div className="cartao divide-y divide-slate-100 p-0">
          {porDespesa.map((g) => linha(g, g[0].despesa.id))}
        </div>
      )}

      {visao === 'desembolso' && (
        <>
          <div className="flex overflow-hidden self-start rounded-lg border border-slate-300 text-sm w-fit">
            {([['cartao', 'Por cartão'], ['titular', 'Por titular + adicionais']] as const).map(([v, rotulo]) => (
              <button key={v} onClick={() => setAgruparFaturas(v)} className={`px-3 py-1.5 ${agruparFaturas === v ? 'bg-marca-700 text-white' : 'bg-white'}`}>
                {rotulo}
              </button>
            ))}
          </div>
          {faturas.map(({ chave, parcelas }) => {
            const p0 = parcelas[0]
            const titularId = agruparFaturas === 'titular' ? titularDe(p0.despesa.conta_id) : p0.despesa.conta_id
            const adicionais = agruparFaturas === 'titular'
              ? [...new Set(parcelas.map((p) => p.despesa.conta_id))].filter((id) => id !== titularId).map((id) => nomeConta(id))
              : []
            const cheio = parcelas.reduce((s, p) => s + p.valor_centavos, 0)
            const porResp = new Map<string, number>()
            for (const r of parcelas.flatMap((p) => p.parcela_rateios)) porResp.set(r.responsavel_id, (porResp.get(r.responsavel_id) ?? 0) + r.valor_centavos)
            const familia = [...porResp].filter(([id]) => tipos.get(id) === 'familia').reduce((s, [, v]) => s + v, 0)
            const terceiros = [...porResp].filter(([id]) => tipos.get(id) === 'terceiro')
            return (
              <details key={chave} className="cartao p-0" open>
                <summary className="cursor-pointer list-none px-3 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">
                      Fatura {nomeConta(titularId)} {rotuloMesFatura(p0.mes_fatura!)}
                      <span className="ml-1 text-xs font-normal text-slate-500">vence {formatarData(p0.data_desembolso)}</span>
                    </span>
                    <span className="font-bold tabular-nums">{formatarBRL(cheio)}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    seus {formatarBRL(familia, false)}
                    {terceiros.map(([id, v]) => ` · a receber de ${nomeResp(id)} ${formatarBRL(v, false)}`)}
                  </div>
                  {adicionais.length > 0 && <div className="text-xs text-violet-700">+ adicionais: {adicionais.join(', ')}</div>}
                </summary>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {parcelas.map((p) => linha([p], p.id))}
                </div>
              </details>
            )
          })}
          {outros.length > 0 && (
            <div className="cartao p-0">
              <h3 className="px-3 pt-3 text-sm font-semibold text-slate-600">Outros pagamentos</h3>
              <div className="divide-y divide-slate-100">
                {outros.map((p) => linha([p], p.id))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
