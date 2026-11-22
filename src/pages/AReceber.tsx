import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useCadastros } from '../lib/cadastros'
import { buscarAReceber, marcarRecebido, type ItemAReceber } from '../lib/consultas'
import { formatarBRL } from '../lib/dinheiro'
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
  const [dataReceb, setDataReceb] = useState(hojeISO())
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const q = useQuery({ queryKey: ['a-receber', incluirRecebidos], queryFn: () => buscarAReceber(incluirRecebidos) })

  const nomeResp = (id: string) => cad.responsaveis.find((r) => r.id === id)?.nome ?? '?'
  const nomeConta = (id: string | null) => cad.contas.find((c) => c.id === id)?.nome ?? ''
  const nomeSub = (id: string) => cad.subgrupos.find((s) => s.id === id)?.nome ?? ''

  // Agrupa: terceiro → fatura (crédito) ou mês (demais formas).
  const porTerceiro = new Map<string, Map<string, Bloco>>()
  for (const it of q.data ?? []) {
    const p = it.parcela
    const mes = p.mes_fatura ?? primeiroDiaDoMes(p.data_desembolso)
    const chave = p.mes_fatura ? `f|${p.despesa.conta_id}|${mes}` : `m|${mes}`
    const titulo = p.mes_fatura ? `Fatura ${nomeConta(p.despesa.conta_id)} ${rotuloMesFatura(mes)}` : `Pagamentos de ${rotuloMesFatura(mes)}`
    const blocos = porTerceiro.get(it.responsavel_id) ?? new Map<string, Bloco>()
    const b = blocos.get(chave) ?? { chave, titulo, ordem: mes + chave, itens: [] }
    b.itens.push(it)
    blocos.set(chave, b)
    porTerceiro.set(it.responsavel_id, blocos)
  }
  const terceiros = [...porTerceiro.entries()].sort((a, b) => nomeResp(a[0]).localeCompare(nomeResp(b[0]), 'pt-BR'))

  async function alternar(responsavelId: string, itens: ItemAReceber[], recebido: boolean) {
    setErro(null)
    setOcupado(true)
    try {
      await marcarRecebido(responsavelId, itens.map((i) => i.parcela_id), recebido ? dataReceb : null)
      await qc.invalidateQueries({ queryKey: ['a-receber'] })
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const saldo = (itens: ItemAReceber[]) => itens.filter((i) => !i.recebido_em).reduce((s, i) => s + i.valor_centavos, 0)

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
      </div>
      {!online && <p className="text-sm text-slate-500">Sem conexão: esta tela precisa de internet.</p>}
      {q.isLoading && <p className="text-slate-500">Carregando…</p>}
      {(q.error || erro) && <p className="text-red-700">{erro ?? mensagemErro(q.error)}</p>}
      {q.data && terceiros.length === 0 && <p className="text-center text-slate-500">Nada a receber. 🎉</p>}

      {terceiros.map(([respId, blocos]) => {
        const todos = [...blocos.values()].flatMap((b) => b.itens)
        return (
          <section key={respId} className="cartao space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className="text-base font-semibold">{nomeResp(respId)}</h3>
              <span className="text-lg font-bold tabular-nums">{formatarBRL(saldo(todos))}</span>
            </div>
            {[...blocos.values()].sort((a, b) => a.ordem.localeCompare(b.ordem)).map((b) => {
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
                        return (
                          <li key={i.parcela_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                            <input
                              type="checkbox"
                              className="h-5 w-5 accent-marca-700"
                              checked={!!i.recebido_em}
                              disabled={ocupado || !online}
                              onChange={(e) => alternar(respId, [i], e.target.checked)}
                              aria-label="Recebido"
                            />
                            <span className="min-w-0 flex-1">
                              <span className={`block truncate ${i.recebido_em ? 'text-slate-400 line-through' : ''}`}>
                                {formatarDiaMes(d.data)} · {d.loja || nomeSub(d.subgrupo_id)}
                                {d.qtd_parcelas > 1 ? ` (${i.parcela.numero}/${d.qtd_parcelas})` : ''}
                              </span>
                              {i.recebido_em && <span className="block text-xs text-marca-700">recebido em {formatarData(i.recebido_em)}</span>}
                            </span>
                            <span className="tabular-nums">{formatarBRL(i.valor_centavos)}</span>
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
