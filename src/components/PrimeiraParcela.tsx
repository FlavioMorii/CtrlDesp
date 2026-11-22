import { useState } from 'react'
import { formatarBRL } from '../lib/dinheiro'
import type { EscolhaFatura } from '../lib/despesa'
import {
  datasDaFatura,
  dividirValor,
  formatarData,
  formatarDiaMes,
  rotuloMesFatura,
  somarMesesFatura,
  type AnaliseFatura,
  type CartaoConfig,
  type DataISO,
} from '../lib/parcelas'

interface Props {
  analise: AnaliseFatura
  cartao: CartaoConfig
  escolha: EscolhaFatura
  onEscolha: (e: EscolhaFatura) => void
  qtdParcelas: number
  valorCentavos: number | null
}

/** Mostra a 1ª parcela prevista e, perto do fechamento, exige a confirmação da fatura (§5.3). */
export default function PrimeiraParcela({ analise, cartao, escolha, onEscolha, qtdParcelas, valorCentavos }: Props) {
  const [aberto, setAberto] = useState(false)
  const calculada = analise.calculada.mesFatura
  const escolhida = escolha.mesFatura ?? calculada
  const info = datasDaFatura(escolhida, cartao)
  const manual = escolhida !== calculada
  const ultima = somarMesesFatura(escolhida, qtdParcelas - 1)
  const valores = valorCentavos && valorCentavos >= qtdParcelas ? dividirValor(valorCentavos, qtdParcelas) : null

  const escolher = (mes: DataISO) => {
    onEscolha({ mesFatura: mes, confirmada: true })
    setAberto(false)
  }

  const opcoes: { mes: DataISO; rotulo: string }[] = analise.naMargem
    ? [
        { mes: calculada, rotulo: 'Mês calculado' },
        { mes: analise.alternativa.mesFatura, rotulo: analise.sentidoAlternativa === 'seguinte' ? 'Mês seguinte' : 'Mês anterior' },
      ]
    : [
        { mes: somarMesesFatura(calculada, -1), rotulo: 'Mês anterior' },
        { mes: calculada, rotulo: 'Mês calculado' },
        { mes: somarMesesFatura(calculada, 1), rotulo: 'Mês seguinte' },
      ]

  const destaque = analise.naMargem
  const mostrarOpcoes = destaque || aberto

  return (
    <div className={`rounded-lg border p-3 text-sm ${destaque ? (escolha.confirmada ? 'border-amber-300 bg-amber-50' : 'border-orange-400 bg-orange-50') : 'border-slate-200 bg-slate-50'}`}>
      <button type="button" className="w-full text-left" onClick={() => !destaque && setAberto((v) => !v)} title={destaque ? undefined : 'Toque para trocar a fatura'}>
        <span className="font-medium">1ª parcela:</span> fatura de <strong>{rotuloMesFatura(escolhida)}</strong>, vence em {formatarData(info.vencimento)}
        {manual && <span className="ml-1 rounded bg-slate-200 px-1 text-xs" title="Fatura alterada manualmente">✎ manual</span>}
        {qtdParcelas > 1 && (
          <span className="block text-slate-600">
            {qtdParcelas}x{valores ? ` de ${formatarBRL(valores[1])}${valores[0] !== valores[1] ? ` (1ª ${formatarBRL(valores[0])})` : ''}` : ''} — última em {rotuloMesFatura(ultima)}
          </span>
        )}
        {!destaque && !aberto && <span className="block text-xs text-slate-500">Toque para trocar a fatura</span>}
      </button>

      {destaque && (
        <p className="mt-2 font-medium text-orange-800">
          ⚠ Compra próxima ao fechamento (dia {formatarDiaMes(analise.fechamentoProximo)}). Confirme a fatura da 1ª parcela.
        </p>
      )}

      {mostrarOpcoes && (
        <div className="mt-2 flex flex-wrap gap-2">
          {opcoes.map((o) => {
            const venc = datasDaFatura(o.mes, cartao).vencimento
            const selecionada = o.mes === escolhida
            const marcada = selecionada && (escolha.confirmada || !destaque)
            return (
              <button
                key={o.mes}
                type="button"
                onClick={() => escolher(o.mes)}
                className={`rounded-lg border px-3 py-2 text-left ${
                  marcada ? 'border-marca-700 bg-marca-700 text-white' : selecionada ? 'border-2 border-dashed border-marca-700 bg-white' : 'border-slate-300 bg-white'
                }`}
              >
                <span className="block text-xs opacity-80">{o.rotulo}</span>
                Fatura {rotuloMesFatura(o.mes)} (vence {formatarDiaMes(venc)})
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
