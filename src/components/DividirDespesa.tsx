import { useState } from 'react'
import { completarCentavos, formatarBRL } from '../lib/dinheiro'
import { divisoesParaEntrada, type DivisaoForm } from '../lib/despesa'
import { calcularRateio } from '../lib/rateio'
import type { Responsavel } from '../lib/tipos'

interface Props {
  totalCentavos: number | null
  responsaveis: Responsavel[]
  padraoId: string | null
  onPadrao: (id: string) => void
  divisoes: DivisaoForm[]
  onChange: (d: DivisaoForm[]) => void
}

/** Seção expansível "Dividir" (§6): partes de outros responsáveis; o restante fica com o padrão. */
export default function DividirDespesa({ totalCentavos, responsaveis, padraoId, onPadrao, divisoes, onChange }: Props) {
  const [aberto, setAberto] = useState(divisoes.length > 0)
  const nome = (id: string | null) => responsaveis.find((r) => r.id === id)?.nome ?? '—'

  const div = divisoesParaEntrada(divisoes)
  const rateio = totalCentavos && padraoId && div.ok ? calcularRateio(totalCentavos, padraoId, div.entradas) : null
  const erro = !div.ok && divisoes.length > 0 ? div.erro : rateio && !rateio.ok ? rateio.erro : null
  const restante = rateio?.ok ? (rateio.rateios.find((r) => r.responsavel_id === padraoId)?.valor_centavos ?? 0) : null

  const resumo =
    divisoes.length === 0
      ? `Tudo com ${nome(padraoId)}`
      : rateio?.ok
        ? rateio.rateios.map((r) => `${nome(r.responsavel_id)} ${formatarBRL(r.valor_centavos)}`).join(' · ')
        : 'Divisão incompleta'

  const atualizar = (i: number, parcial: Partial<DivisaoForm>) => onChange(divisoes.map((d, j) => (j === i ? { ...d, ...parcial } : d)))
  const disponiveis = (atual: string) =>
    responsaveis.filter((r) => r.id !== padraoId && (r.id === atual || !divisoes.some((d) => d.responsavelId === r.id)))

  function adicionar() {
    const livre = responsaveis.find((r) => r.id !== padraoId && !divisoes.some((d) => d.responsavelId === r.id))
    onChange([...divisoes, { responsavelId: livre?.id ?? '', modo: 'valor', texto: '' }])
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <button type="button" onClick={() => setAberto((v) => !v)} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm">
        <span>
          <span className="font-medium">Dividir</span> <span className="text-slate-500">— {resumo}</span>
        </span>
        <span className="text-slate-400">{aberto ? '▲' : '▼'}</span>
      </button>
      {aberto && (
        <div className="space-y-2 border-t border-slate-100 p-3">
          {divisoes.map((d, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <select className="campo w-auto min-w-0 flex-1" value={d.responsavelId} onChange={(e) => atualizar(i, { responsavelId: e.target.value })}>
                <option value="">Responsável…</option>
                {disponiveis(d.responsavelId).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                    {r.tipo === 'terceiro' ? ' (terceiro)' : ''}
                  </option>
                ))}
              </select>
              <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm">
                {(['valor', 'percentual'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => atualizar(i, { modo: m })} className={`px-2 py-2 ${d.modo === m ? 'bg-marca-700 text-white' : 'bg-white'}`}>
                    {m === 'valor' ? 'R$' : '%'}
                  </button>
                ))}
              </div>
              <input
                className="campo w-24"
                inputMode="decimal"
                placeholder={d.modo === 'valor' ? '0,00' : '50'}
                value={d.texto}
                onChange={(e) => atualizar(i, { texto: e.target.value })}
                onBlur={() => d.modo === 'valor' && atualizar(i, { texto: completarCentavos(d.texto) })}
              />
              <button type="button" onClick={() => onChange(divisoes.filter((_, j) => j !== i))} className="px-2 text-red-600" aria-label="Remover">
                ✕
              </button>
            </div>
          ))}
          <button type="button" onClick={adicionar} className="btn-secundario py-1 text-sm">
            + Adicionar responsável
          </button>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>{divisoes.length ? 'Restante' : 'Tudo'}{restante !== null && divisoes.length ? ` (${formatarBRL(restante)})` : ''} fica com</span>
            <select className="campo w-auto" value={padraoId ?? ''} onChange={(e) => onPadrao(e.target.value)}>
              {responsaveis.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome}
                </option>
              ))}
            </select>
          </div>
          {erro && <p className="text-sm text-red-700">{erro}</p>}
        </div>
      )}
    </div>
  )
}
