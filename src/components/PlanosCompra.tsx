import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useConfirmacao } from './Confirmar'
import { centavosParaInput, formatarBRL, parseBRL } from '../lib/dinheiro'
import { formatarData, parseISO, somarMeses, toISO, type DataISO } from '../lib/parcelas'
import { criarPlanoCompra, excluirPlanoCompra, montarAcompanhamento, type PlanoRecebimento } from '../lib/planosRecebimento'
import type { RecebimentoRegistro } from '../lib/recebimentos'
import { mensagemErro } from '../lib/supabase'

export interface CompraSemPlano {
  compraId: string
  rotulo: string
  /** Total da compra para este terceiro (sugestão do plano). */
  total: number
  /** Quanto ele ainda deve nesta compra. */
  aberto: number
}

interface Props {
  respId: string
  nome: string
  /** Planos de compra deste terceiro. */
  planos: PlanoRecebimento[]
  /** Pagamentos registrados deste terceiro (com ou sem plano). */
  recebimentos: RecebimentoRegistro[]
  compras: CompraSemPlano[]
  online: boolean
  hoje: DataISO
}

/** Primeiro dia do mês seguinte a uma data. */
function primeiroDiaDoProximoMes(data: DataISO): DataISO {
  const h = parseISO(data)
  const r = somarMeses(h.a, h.m, 1)
  return toISO(r.a, r.m, 1)
}

/** Planos de pagamento por compra: resumo de cada plano e criação para compras que ainda não têm plano. */
export default function PlanosCompra({ respId, nome, planos, recebimentos, compras, online, hoje }: Props) {
  const qc = useQueryClient()
  const { confirmar, dialogo } = useConfirmacao()
  const [criando, setCriando] = useState<CompraSemPlano | null>(null)
  const [total, setTotal] = useState('')
  const [parcelas, setParcelas] = useState('12')
  const [primeira, setPrimeira] = useState<DataISO>('')
  const [descricao, setDescricao] = useState('')
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set())
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const livres = recebimentos.filter((r) => r.plano_id === null)

  function abrirCriacao(c: CompraSemPlano) {
    setErro(null)
    setCriando(c)
    setTotal(centavosParaInput(c.total))
    setParcelas('12')
    setPrimeira(primeiroDiaDoProximoMes(hoje))
    setDescricao(c.rotulo)
    setEscolhidos(new Set())
  }

  async function criar() {
    if (!criando) return
    setErro(null)
    const valor = parseBRL(total)
    const n = Number(parcelas)
    if (valor === null || valor <= 0) return setErro('Informe o total da compra.')
    if (!Number.isInteger(n) || n < 1 || n > 120) return setErro('Informe de 1 a 120 parcelas.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(primeira)) return setErro('Informe a data da 1ª parcela.')
    setOcupado(true)
    try {
      await criarPlanoCompra({
        responsavelId: respId,
        compraId: criando.compraId,
        descricao,
        valorTotal: valor,
        parcelas: n,
        primeiraData: primeira,
        recebimentoIds: [...escolhidos],
      })
      await qc.invalidateQueries({ queryKey: ['planos-recebimento'] })
      await qc.invalidateQueries({ queryKey: ['recebimentos'] })
      await qc.invalidateQueries({ queryKey: ['a-receber'] })
      setCriando(null)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  async function excluir(p: PlanoRecebimento) {
    if (!(await confirmar(`Excluir o plano "${p.descricao ?? 'da compra'}"? As parcelas da compra voltam para a lista de A receber.`))) return
    setErro(null)
    setOcupado(true)
    try {
      await excluirPlanoCompra(p.id)
      await qc.invalidateQueries({ queryKey: ['planos-recebimento'] })
      await qc.invalidateQueries({ queryKey: ['a-receber'] })
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="space-y-2 text-sm">
      {planos.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium text-slate-700">Planos por compra</h4>
          {planos.map((p) => {
            const pagos = recebimentos.filter((r) => r.plano_id === p.id).map((r) => ({ valor_centavos: r.valor_centavos, data: r.data }))
            const ac = montarAcompanhamento(p, pagos, hoje, false)
            const pct = ac.totalCentavos > 0 ? Math.round((ac.pagoCentavos / ac.totalCentavos) * 100) : 0
            return (
              <div key={p.id} className="rounded-lg border border-marca-200 bg-white p-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{p.descricao ?? 'Compra'}</div>
                    <div className="text-xs text-slate-500">
                      {p.parcelas}x a partir de {formatarData(p.primeira_data)} · pago {formatarBRL(ac.pagoCentavos)} de {formatarBRL(ac.totalCentavos)} ({pct}%)
                      {ac.atrasadas > 0 ? ` · ${ac.atrasadas} em atraso` : ''}
                    </div>
                  </div>
                  <button className="btn-secundario shrink-0 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => excluir(p)}>
                    Excluir plano
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {compras.length > 0 && !criando && (
        <div className="space-y-1">
          <h4 className="font-medium text-slate-700">Criar plano para uma compra</h4>
          <ul className="divide-y divide-slate-100">
            {compras.map((c) => (
              <li key={c.compraId} className="flex items-center justify-between gap-2 py-1.5">
                <span className="min-w-0 truncate text-xs text-slate-600">
                  {c.rotulo} · total {formatarBRL(c.total)} · em aberto {formatarBRL(c.aberto)}
                </span>
                <button className="btn-secundario shrink-0 py-0.5 text-xs" disabled={ocupado || !online} onClick={() => abrirCriacao(c)}>
                  Criar plano
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {criando && (
        <div className="space-y-2 rounded-lg border border-marca-200 bg-white p-3">
          <div className="font-medium">Plano para: {criando.rotulo}</div>
          <p className="text-xs text-slate-500">
            As parcelas desta compra saem da lista de A receber e passam a ser as do plano. Os pagamentos já registrados que você marcar entram no plano (e deixam de dar baixa nas parcelas).
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-slate-600">
              Total combinado
              <input className="campo block w-28 py-1 text-sm" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Parcelas
              <input className="campo block w-20 py-1 text-sm" inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value)} />
            </label>
            <label className="text-xs text-slate-600">
              Data da 1ª parcela
              <input type="date" className="campo block w-auto py-1 text-sm" value={primeira} onChange={(e) => setPrimeira(e.target.value)} />
            </label>
            <label className="min-w-0 flex-1 text-xs text-slate-600">
              Descrição
              <input className="campo block w-full py-1 text-sm" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
            </label>
          </div>
          {livres.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs text-slate-600">Pagamentos de {nome} que entram neste plano:</div>
              <ul className="max-h-48 space-y-1 overflow-auto">
                {livres.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={escolhidos.has(r.id)}
                      onChange={(e) =>
                        setEscolhidos((s) => {
                          const n = new Set(s)
                          if (e.target.checked) n.add(r.id)
                          else n.delete(r.id)
                          return n
                        })
                      }
                    />
                    <span className="min-w-0 truncate">
                      {formatarData(r.data)} · {r.descricao || 'recebimento'} · {formatarBRL(r.valor_centavos)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-2">
            <button className="btn-primario py-1 text-sm" disabled={ocupado || !online} onClick={criar}>
              {ocupado ? 'Criando…' : 'Criar plano'}
            </button>
            <button className="btn-secundario py-1 text-sm" disabled={ocupado} onClick={() => setCriando(null)}>
              Cancelar
            </button>
          </div>
          {erro && <p className="text-xs text-red-700">{erro}</p>}
        </div>
      )}
      {!criando && erro && <p className="text-xs text-red-700">{erro}</p>}
      {dialogo}
    </div>
  )
}
