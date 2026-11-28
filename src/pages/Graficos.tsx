import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useCadastros } from '../lib/cadastros'
import { formatarBRL } from '../lib/dinheiro'
import {
  buscarParcelasPeriodo,
  periodoPredefinido,
  PREDEFINIDOS,
  totaisPorGrupo,
  type ParcelaGrafico,
  type PeriodoDef,
  type Predefinido,
  type VisaoValor,
} from '../lib/graficos'
import { formatarData } from '../lib/parcelas'
import { useOnline } from '../lib/online'
import { mensagemErro } from '../lib/supabase'

// Paleta categórica (light), slots 1 a 6 na ordem fixa. "Demais" usa cinza neutro, sem cor de série.
const CORES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300']
const COR_DEMAIS = '#8a8985'
// Até 4 períodos na comparação, com as 4 primeiras cores.
const CORES_PERIODOS = CORES.slice(0, 4)
const MAX_PERIODOS = 4
const MAX_GRUPOS_COMPARACAO = 8
const MAX_FATIAS = 6

type Escolha = Predefinido | 'personalizado'
interface Janela {
  escolha: Escolha
  ini: string
  fim: string
}

const JANELA_INICIAL: Janela = { escolha: 'mes_atual', ini: '', fim: '' }

function resolverJanela(j: Janela): PeriodoDef | null {
  if (j.escolha !== 'personalizado') return periodoPredefinido(j.escolha)
  if (!j.ini || !j.fim || j.ini > j.fim) return null
  return { ini: j.ini, fim: j.fim }
}

/** Seletor de período: predefinidos ou datas próprias. */
function SeletorPeriodo({ valor, onChange, rotulo }: { valor: Janela; onChange: (j: Janela) => void; rotulo: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={`periodo-${rotulo}`}>{rotulo}</label>
      <select id={`periodo-${rotulo}`} className="campo w-auto" value={valor.escolha} onChange={(e) => onChange({ ...valor, escolha: e.target.value as Escolha })}>
        {PREDEFINIDOS.map((p) => <option key={p.valor} value={p.valor}>{p.rotulo}</option>)}
        <option value="personalizado">Período próprio</option>
      </select>
      {valor.escolha === 'personalizado' && (
        <>
          <input type="date" aria-label="De" className="campo w-auto" value={valor.ini} onChange={(e) => onChange({ ...valor, ini: e.target.value })} />
          <span className="text-sm text-slate-500">a</span>
          <input type="date" aria-label="Até" className="campo w-auto" value={valor.fim} onChange={(e) => onChange({ ...valor, fim: e.target.value })} />
        </>
      )}
    </div>
  )
}

/** Pizza com até 6 fatias. Cada fatia tem um título (tooltip). A legenda ao lado traz os valores. */
function Pizza({ fatias }: { fatias: { nome: string; valor: number; cor: string }[] }) {
  const total = fatias.reduce((s, f) => s + f.valor, 0)
  if (total <= 0) return null
  const R = 90
  const C = 100
  let angulo = -Math.PI / 2
  const paths = fatias.map((f) => {
    const a = (f.valor / total) * 2 * Math.PI
    const x1 = C + R * Math.cos(angulo)
    const y1 = C + R * Math.sin(angulo)
    angulo += a
    const x2 = C + R * Math.cos(angulo)
    const y2 = C + R * Math.sin(angulo)
    const d = fatias.length === 1 ? '' : `M ${C} ${C} L ${x1} ${y1} A ${R} ${R} 0 ${a > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`
    return { ...f, d, pct: (f.valor / total) * 100 }
  })
  return (
    <svg viewBox="0 0 200 200" className="h-56 w-56 shrink-0" role="img" aria-label="Distribuição dos gastos por grupo">
      {paths.map((p) =>
        p.d ? (
          <path key={p.nome} d={p.d} fill={p.cor} stroke="#fcfcfb" strokeWidth={2}>
            <title>{`${p.nome}: ${formatarBRL(p.valor)} (${p.pct.toFixed(1).replace('.', ',')}%)`}</title>
          </path>
        ) : (
          <circle key={p.nome} cx={C} cy={C} r={R} fill={p.cor}>
            <title>{`${p.nome}: ${formatarBRL(p.valor)}`}</title>
          </circle>
        ),
      )}
    </svg>
  )
}

/** Barras horizontais agrupadas: uma linha por grupo, uma barra por período. Valores ao lado de cada barra. */
function BarrasAgrupadas({ linhas, periodos }: { linhas: { rotulo: string; valores: number[] }[]; periodos: { rotulo: string; cor: string }[] }) {
  const max = Math.max(1, ...linhas.flatMap((l) => l.valores))
  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap gap-3 text-sm" aria-label="Legenda dos períodos">
        {periodos.map((p) => (
          <li key={p.rotulo} className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: p.cor }} />
            {p.rotulo}
          </li>
        ))}
      </ul>
      {linhas.map((l) => (
        <div key={l.rotulo} className="space-y-1">
          <div className="text-sm font-medium">{l.rotulo}</div>
          {l.valores.map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="h-4 rounded-r" style={{ width: `${(v / max) * 100}%`, minWidth: v > 0 ? 2 : 0, background: periodos[i].cor, boxShadow: '0 0 0 2px #fcfcfb inset' }} />
              <span className="shrink-0 text-xs tabular-nums text-slate-600">{formatarBRL(v)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function Graficos() {
  const cad = useCadastros()
  const online = useOnline()
  const [visao, setVisao] = useState<VisaoValor>('meus')
  const [aba, setAba] = useState<'distribuicao' | 'comparar'>('distribuicao')
  const [janela, setJanela] = useState<Janela>(JANELA_INICIAL)
  const [comparados, setComparados] = useState<Janela[]>([
    { escolha: 'ano_atual', ini: '', fim: '' },
    { escolha: 'ano_anterior', ini: '', fim: '' },
  ])

  const tipos = useMemo(() => new Map(cad.responsaveis.map((r) => [r.id, r.tipo])), [cad.responsaveis])
  const nomeGrupo = (id: string) => cad.grupos.find((g) => g.id === id)?.nome ?? '?'
  // Transferências (ex.: recarga de tag) não entram nos gráficos de gasto.
  const gastos = (ps: ParcelaGrafico[]) => ps.filter((p) => cad.grupos.find((g) => g.id === p.despesa.grupo_id)?.conta_como_gasto !== false)

  // ----- Pizza: um período -----
  const periodo = resolverJanela(janela)
  const qPizza = useQuery({
    queryKey: ['graficos', 'pizza', periodo?.ini, periodo?.fim],
    queryFn: () => buscarParcelasPeriodo(periodo!.ini, periodo!.fim),
    enabled: !!periodo && online,
  })
  const totais = totaisPorGrupo(gastos((qPizza.data ?? []) as ParcelaGrafico[]), visao, tipos)
  const totalPizza = totais.reduce((s, t) => s + t.centavos, 0)
  // Até MAX_FATIAS fatias: as maiores e, se sobrar mais, um "Demais" que agrega o resto.
  const fatias = (() => {
    if (totais.length <= MAX_FATIAS) return totais.map((t, i) => ({ nome: nomeGrupo(t.grupoId), valor: t.centavos, cor: CORES[i] }))
    const topo = totais.slice(0, MAX_FATIAS - 1)
    const demais = totais.slice(MAX_FATIAS - 1).reduce((s, t) => s + t.centavos, 0)
    return [
      ...topo.map((t, i) => ({ nome: nomeGrupo(t.grupoId), valor: t.centavos, cor: CORES[i] })),
      { nome: 'Demais', valor: demais, cor: COR_DEMAIS },
    ]
  })()

  // ----- Comparação: até 4 períodos -----
  const periodosComp = comparados.map(resolverJanela)
  const qComp = useQueries({
    queries: periodosComp.map((p) => ({
      queryKey: ['graficos', 'comparar', p?.ini, p?.fim],
      queryFn: () => buscarParcelasPeriodo(p!.ini, p!.fim),
      enabled: !!p && online,
    })),
  })
  const mapasComp = qComp.map((q) => new Map(totaisPorGrupo(gastos((q.data ?? []) as ParcelaGrafico[]), visao, tipos).map((t) => [t.grupoId, t.centavos])))
  const linhasComp = useMemo(() => {
    const ids = new Set<string>()
    mapasComp.forEach((m) => m.forEach((_, id) => ids.add(id)))
    const porTotal = [...ids]
      .map((id) => ({ id, valores: mapasComp.map((m) => m.get(id) ?? 0) }))
      .sort((a, b) => b.valores.reduce((s, v) => s + v, 0) - a.valores.reduce((s, v) => s + v, 0))
    const topo = porTotal.slice(0, MAX_GRUPOS_COMPARACAO)
    const resto = porTotal.slice(MAX_GRUPOS_COMPARACAO)
    const linhas = topo.map((l) => ({ rotulo: nomeGrupo(l.id), valores: l.valores }))
    if (resto.length) {
      linhas.push({
        rotulo: 'Outros grupos',
        valores: mapasComp.map((_, i) => resto.reduce((s, l) => s + l.valores[i], 0)),
      })
    }
    return linhas
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qComp.map((q) => q.dataUpdatedAt).join(','), cad.grupos])

  const periodosLegenda = comparados.map((_, i) => {
    const p = periodosComp[i]
    const rotulo = p ? `${formatarData(p.ini)} a ${formatarData(p.fim)}` : 'período inválido'
    return { rotulo, cor: CORES_PERIODOS[i] }
  })

  const atualizarComparado = (i: number, j: Janela) => setComparados((c) => c.map((x, k) => (k === i ? j : x)))

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Gráficos</h2>
        <Link to="/despesas" className="btn-secundario px-3 py-1 text-sm">‹ Despesas</Link>
      </div>

      {!online && <p className="text-sm text-slate-500">Os gráficos precisam de internet.</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm w-fit" role="tablist">
          {([['distribuicao', 'Distribuição por grupo'], ['comparar', 'Comparar períodos']] as const).map(([v, rotulo]) => (
            <button key={v} role="tab" aria-selected={aba === v} onClick={() => setAba(v)} className={`px-3 py-1.5 ${aba === v ? 'bg-marca-700 text-white' : 'bg-white'}`}>
              {rotulo}
            </button>
          ))}
        </div>

        <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm w-fit">
          {(['meus', 'cheio'] as const).map((v) => (
            <button key={v} onClick={() => setVisao(v)} className={`px-3 py-1.5 ${visao === v ? 'bg-marca-700 text-white' : 'bg-white'}`}>
              {v === 'meus' ? 'Meus gastos' : 'Valor cheio'}
            </button>
          ))}
        </div>
      </div>

      {/* ----- Pizza ----- */}
      {aba === 'distribuicao' && (
      <section className="cartao space-y-3">
        <h3 className="font-semibold">Distribuição por grupo</h3>
        <SeletorPeriodo valor={janela} onChange={setJanela} rotulo="Período da distribuição" />
        {!periodo && <p className="text-sm text-amber-700">Escolha as duas datas do período.</p>}
        {qPizza.isLoading && <p className="text-slate-500">Carregando…</p>}
        {qPizza.error && <p className="text-red-700">{mensagemErro(qPizza.error)}</p>}
        {periodo && qPizza.data && totalPizza === 0 && <p className="text-slate-500">Nenhuma despesa neste período.</p>}
        {totalPizza > 0 && (
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <Pizza fatias={fatias} />
            <ul className="w-full min-w-0 flex-1 space-y-1.5 text-sm">
              {fatias.map((f) => (
                <li key={f.nome} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: f.cor }} />
                    <span className="truncate">{f.nome}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatarBRL(f.valor)} <span className="text-slate-500">({((f.valor / totalPizza) * 100).toFixed(1).replace('.', ',')}%)</span>
                  </span>
                </li>
              ))}
              <li className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{formatarBRL(totalPizza)}</span>
              </li>
            </ul>
          </div>
        )}
      </section>
      )}

      {/* ----- Comparação de períodos ----- */}
      {aba === 'comparar' && (
      <section className="cartao space-y-3">
        <h3 className="font-semibold">Comparar períodos</h3>
        <p className="text-sm text-slate-600">Cada grupo mostra uma barra por período. Até {MAX_PERIODOS} períodos.</p>
        <div className="space-y-2">
          {comparados.map((j, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: CORES_PERIODOS[i] }} />
              <SeletorPeriodo valor={j} onChange={(x) => atualizarComparado(i, x)} rotulo={`Período ${i + 1}`} />
              {comparados.length > 1 && (
                <button type="button" className="text-sm text-red-600 underline" onClick={() => setComparados((c) => c.filter((_, k) => k !== i))}>
                  Remover
                </button>
              )}
            </div>
          ))}
        </div>
        {comparados.length < MAX_PERIODOS && (
          <button type="button" className="btn-secundario py-1 text-sm" onClick={() => setComparados((c) => [...c, { escolha: 'mes_anterior', ini: '', fim: '' }])}>
            + Adicionar período
          </button>
        )}
        {qComp.some((q) => q.isLoading) && <p className="text-slate-500">Carregando…</p>}
        {qComp.map((q, i) => (q.error ? <p key={i} className="text-red-700">Período {i + 1}: {mensagemErro(q.error)}</p> : null))}
        {linhasComp.length > 0 ? (
          <BarrasAgrupadas linhas={linhasComp} periodos={periodosLegenda} />
        ) : (
          !qComp.some((q) => q.isLoading) && <p className="text-slate-500">Nenhuma despesa nos períodos escolhidos.</p>
        )}
      </section>
      )}
    </div>
  )
}
