import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useConfirmacao } from './Confirmar'
import { centavosParaInput, formatarBRL, parseBRL } from '../lib/dinheiro'
import { formatarData, hojeISO, parseISO, rotuloMesFatura, somarMeses, toISO, type DataISO } from '../lib/parcelas'
import { atualizarPlano, buscarPlanos, criarPlano, excluirPlano, montarAcompanhamento, type PlanoRecebimento, type SituacaoParcela } from '../lib/planosRecebimento'
import type { RecebimentoRegistro } from '../lib/recebimentos'
import { mensagemErro } from '../lib/supabase'
import CampoValor from './CampoValor'
import { useEdicaoNaoSalva } from '../lib/alteracoes'

interface Props {
  respId: string
  nome: string
  /** Quanto o terceiro ainda deve (usado como sugestão do total do plano). */
  saldoAberto: number
  pagamentos: RecebimentoRegistro[]
  online: boolean
  /** Como nas parcelas do cartão: parcelas com vencimento futuro só aparecem quando marcado. */
  mostrarNaoVencidas: boolean
}

const ROTULO: Record<SituacaoParcela, { texto: string; classe: string }> = {
  pago: { texto: 'pago', classe: 'bg-emerald-100 text-emerald-800' },
  parcial: { texto: 'parcial', classe: 'bg-amber-100 text-amber-800' },
  atrasado: { texto: 'atrasado', classe: 'bg-red-100 text-red-800' },
  'a vencer': { texto: 'a vencer', classe: 'bg-slate-100 text-slate-600' },
}

/** Primeiro dia do mês seguinte a uma data. */
function primeiroDiaDoProximoMes(hoje: DataISO): DataISO {
  const h = parseISO(hoje)
  const r = somarMeses(h.a, h.m, 1)
  return toISO(r.a, r.m, 1)
}

/** Acompanhamento do que o terceiro já pagou, contra um plano combinado (parcelas com data prevista). */
export default function AcompanhamentoTerceiro({ respId, nome, saldoAberto, pagamentos, online, mostrarNaoVencidas }: Props) {
  const qc = useQueryClient()
  // Mês/fatura escolhido no totalizador ('todos' ou AAAA-MM).
  const [mesSel, setMesSel] = useState<string>('todos')
  const { confirmar, dialogo } = useConfirmacao()
  const planos = useQuery({ queryKey: ['planos-recebimento'], queryFn: buscarPlanos })
  const plano = (planos.data ?? []).find((p) => p.responsavel_id === respId)
  const hoje = hojeISO()

  // Formulário usado na criação e na manutenção. Na criação, as sugestões são o saldo, 12 parcelas e o mês seguinte.
  const [editando, setEditando] = useState(false)
  const [total, setTotal] = useState<string | null>(null)
  const [parcelas, setParcelas] = useState('12')
  const [primeira, setPrimeira] = useState<DataISO | null>(null)
  const [descricao, setDescricao] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  useEdicaoNaoSalva(editando ? { total, parcelas, primeira, descricao } : null, plano?.id)

  // Abre o formulário de manutenção com os dados atuais do plano.
  function editar(p: PlanoRecebimento) {
    setErro(null)
    setTotal(centavosParaInput(p.valor_total_centavos))
    setParcelas(String(p.parcelas))
    setPrimeira(p.primeira_data)
    setDescricao(p.descricao ?? '')
    setEditando(true)
  }

  function fechar() {
    setEditando(false)
    setErro(null)
    setTotal(null)
    setPrimeira(null)
    setDescricao('')
    setParcelas('12')
  }

  async function salvar() {
    setErro(null)
    const valor = parseBRL(total ?? centavosParaInput(saldoAberto))
    const n = Number(parcelas)
    const data = primeira ?? primeiroDiaDoProximoMes(hoje)
    if (valor === null || valor <= 0) return setErro('Informe o total combinado.')
    if (!Number.isInteger(n) || n < 1 || n > 120) return setErro('Informe de 1 a 120 parcelas.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return setErro('Informe a data da 1ª parcela.')
    setOcupado(true)
    try {
      if (plano) await atualizarPlano(plano.id, { descricao: descricao || null, valorTotal: valor, parcelas: n, primeiraData: data })
      else await criarPlano({ responsavelId: respId, descricao: descricao || null, valorTotal: valor, parcelas: n, primeiraData: data })
      await qc.invalidateQueries({ queryKey: ['planos-recebimento'] })
      fechar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  async function remover() {
    if (!plano) return
    if (!(await confirmar(`Excluir o plano de pagamento de ${nome}? Os recebimentos registrados continuam.`))) return
    setOcupado(true)
    try {
      await excluirPlano(plano.id)
      await qc.invalidateQueries({ queryKey: ['planos-recebimento'] })
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  if (planos.isLoading) return null

  const formulario = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-slate-600">
          Total
          <CampoValor className="campo block w-28 py-1 text-sm" value={total ?? centavosParaInput(saldoAberto)} onValor={setTotal} />
        </label>
        <label className="text-xs text-slate-600">
          Parcelas
          <input className="campo block w-20 py-1 text-sm" inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value)} />
        </label>
        <label className="text-xs text-slate-600">
          Data da 1ª parcela
          <input
            type="date"
            aria-label="Data da primeira parcela"
            className="campo block w-auto py-1 text-sm"
            value={primeira ?? primeiroDiaDoProximoMes(hoje)}
            onChange={(e) => setPrimeira(e.target.value)}
          />
        </label>
        <label className="min-w-0 flex-1 text-xs text-slate-600">
          Descrição (opcional)
          <input className="campo block w-full py-1 text-sm" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="ex.: reembolso da compra" />
        </label>
      </div>
      <div className="flex gap-2">
        <button className="btn-primario py-1 text-sm" disabled={ocupado || !online} onClick={salvar}>
          {plano ? 'Salvar plano' : 'Criar plano'}
        </button>
        {plano && (
          <button className="btn-secundario py-1 text-sm" disabled={ocupado} onClick={fechar}>Cancelar</button>
        )}
      </div>
      {erro && <p className="text-xs text-red-700">{erro}</p>}
    </div>
  )

  if (!plano) {
    return (
      <details className="rounded-lg border border-slate-100 p-2 text-sm">
        <summary className="cursor-pointer text-slate-600">Combinou pagar de outro jeito? Criar plano de pagamento</summary>
        <div className="mt-2 space-y-2">
          <p className="text-xs text-slate-500">
            Sem plano, {nome} paga conforme as parcelas de cada lançamento (fatura do cartão ou data da forma de pagamento), como na lista acima.
            Crie um plano quando o combinado for diferente: as parcelas do plano passam a aparecer a cada mês no lugar das parcelas dos lançamentos,
            e os recebimentos registrados são aplicados a ele em ordem de data.
          </p>
          {formulario}
        </div>
        {dialogo}
      </details>
    )
  }

  const ac = montarAcompanhamento(
    plano,
    pagamentos.map((r) => ({ valor_centavos: r.valor_centavos, data: r.data })),
    hoje,
  )
  // Parcelas visíveis seguem o filtro de não vencidas; o totalizador mostra o mês escolhido (ou o plano todo).
  const visiveis = ac.linhas.filter((l) => mostrarNaoVencidas || l.data <= hoje)
  const meses = [...new Set(visiveis.map((l) => l.data.slice(0, 7)))]
  const mesAtivo = mesSel !== 'todos' && meses.includes(mesSel) ? mesSel : 'todos'
  const linhasMostradas = mesAtivo === 'todos' ? visiveis : visiveis.filter((l) => l.data.slice(0, 7) === mesAtivo)
  const previsto = linhasMostradas.reduce((s, l) => s + l.valor_centavos, 0)
  const recebido = linhasMostradas.reduce((s, l) => s + l.pago_centavos, 0)
  const pct = previsto > 0 ? Math.round((recebido / previsto) * 100) : 0
  const atrasadasMostradas = linhasMostradas.filter((l) => l.situacao === 'atrasado' || (l.situacao === 'parcial' && l.data < hoje)).length

  return (
    <div className="space-y-2 rounded-lg border border-marca-200 bg-white p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">Acompanhamento{plano.descricao ? ` · ${plano.descricao}` : ''}</div>
          <div className="text-xs text-slate-500">
            {plano.parcelas}x combinadas a partir de {formatarData(plano.primeira_data)}
          </div>
        </div>
        {!editando && (
          <div className="flex shrink-0 gap-2">
            <button className="btn-secundario py-0.5 text-xs" disabled={ocupado || !online} onClick={() => editar(plano)}>Editar plano</button>
            <button className="btn-secundario py-0.5 text-xs" disabled={ocupado || !online} onClick={remover}>Excluir plano</button>
          </div>
        )}
      </div>

      {editando && formulario}

      {meses.length > 1 && (
        <div className="flex flex-wrap gap-2 text-xs">
          <button type="button" onClick={() => setMesSel('todos')} className={`chip ${mesAtivo === 'todos' ? 'chip-on' : 'chip-off'}`}>Todos os meses</button>
          {meses.map((m) => (
            <button key={m} type="button" onClick={() => setMesSel(m)} className={`chip ${mesAtivo === m ? 'chip-on' : 'chip-off'}`}>
              {rotuloMesFatura(`${m}-01`)}
            </button>
          ))}
        </div>
      )}

      <div>
        <div className="flex flex-wrap justify-between gap-x-3 text-xs">
          <span>
            {mesAtivo === 'todos' ? 'Plano' : rotuloMesFatura(`${mesAtivo}-01`)}: previsto {formatarBRL(previsto)} · recebido {formatarBRL(recebido)} · em aberto {formatarBRL(previsto - recebido)}
          </span>
          <span>{pct}%</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full bg-marca-600" style={{ width: `${pct}%` }} />
        </div>
        {atrasadasMostradas > 0 && <p className="mt-1 text-xs text-red-700">{atrasadasMostradas} parcela(s) em atraso</p>}
      </div>

      <ul className="divide-y divide-slate-100">
        {linhasMostradas.map((l) => (
          <li key={l.numero} className="flex items-center gap-2 py-1.5">
            <span className="w-12 shrink-0 text-xs text-slate-500">{l.numero}/{plano.parcelas}</span>
            <span className="w-20 shrink-0 text-xs">{formatarData(l.data)}</span>
            <span className="min-w-0 flex-1 tabular-nums">
              {formatarBRL(l.valor_centavos)}
              {l.pago_centavos > 0 && l.situacao !== 'pago' && (
                <span className="text-xs text-slate-500"> · recebido {formatarBRL(l.pago_centavos)}</span>
              )}
            </span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${ROTULO[l.situacao].classe}`}>{ROTULO[l.situacao].texto}</span>
          </li>
        ))}
      </ul>
      {!editando && erro && <p className="text-xs text-red-700">{erro}</p>}
      {dialogo}
    </div>
  )
}
