// Ajusta o valor de uma parcela para o valor do extrato. A diferença vai para a última parcela,
// para o total da compra não mudar. Se a parcela ajustada for a última, a diferença altera o total.
import { buscarDespesa, despesaParaPayload } from './consultas'
import { supabase } from './supabase'
import { enviarDespesa } from './sync'
import type { DataISO } from './parcelas'
import type { ParcelaPayload, PayloadDespesa } from './tipos'
import type { Rateio } from './rateio'

export interface ParcelaAjuste {
  numero: number
  valor_centavos: number
  data_competencia: DataISO
  data_desembolso: DataISO
  mes_fatura: DataISO | null
  rateios: { responsavel_id: string; valor_centavos: number }[]
}

export interface ResultadoAjuste {
  parcelas: ParcelaAjuste[]
  rateios: { responsavel_id: string; valor_centavos: number }[]
  valorTotal: number
}

/** Quem paga a maior parte da parcela leva a diferença (a divisão continua somando o valor). */
function responsavelPrincipal(rateios: { responsavel_id: string; valor_centavos: number }[]): string {
  return [...rateios].sort((a, b) => b.valor_centavos - a.valor_centavos)[0].responsavel_id
}

function somarResponsavel(rateios: { responsavel_id: string; valor_centavos: number }[], id: string, delta: number): void {
  const r = rateios.find((x) => x.responsavel_id === id)
  if (r) r.valor_centavos += delta
  else rateios.push({ responsavel_id: id, valor_centavos: delta })
}

/** Calcula as novas parcelas e divisões. Lança erro se o ajuste deixar algum valor zerado ou negativo. */
export function ajustarParcelas(
  parcelas: ParcelaAjuste[],
  rateiosDespesa: { responsavel_id: string; valor_centavos: number }[],
  numero: number,
  novoValor: number,
): ResultadoAjuste {
  const copia = parcelas.map((p) => ({ ...p, rateios: p.rateios.map((r) => ({ ...r })) }))
  const rateios = rateiosDespesa.map((r) => ({ ...r }))
  const ultima = copia.reduce((a, b) => (b.numero > a.numero ? b : a))
  const alvo = copia.find((p) => p.numero === numero)
  if (!alvo) throw new Error(`Parcela ${numero} não encontrada.`)
  if (!Number.isInteger(novoValor) || novoValor <= 0) throw new Error('O valor do extrato precisa ser maior que zero.')

  const d = novoValor - alvo.valor_centavos
  let valorTotal = rateios.reduce((s, r) => s + r.valor_centavos, 0)
  if (d === 0) return { parcelas: copia, rateios, valorTotal }

  const responsavel = responsavelPrincipal(alvo.rateios)
  const alvoResp = alvo.rateios.find((r) => r.responsavel_id === responsavel)!
  if (alvoResp.valor_centavos + d < 0) throw new Error('Não há como ajustar a divisão desta parcela.')

  alvo.valor_centavos = novoValor
  somarResponsavel(alvo.rateios, responsavel, d)

  if (alvo.numero === ultima.numero) {
    // Última parcela: o total da compra muda pela diferença.
    valorTotal += d
    somarResponsavel(rateios, responsavel, d)
  } else {
    // Não é a última: a diferença sai da última parcela, e o total não muda.
    const novoUltima = ultima.valor_centavos - d
    if (novoUltima <= 0) throw new Error('A última parcela não tem valor suficiente para receber a diferença.')
    const respUltima = ultima.rateios.find((r) => r.responsavel_id === responsavel)
    if ((respUltima?.valor_centavos ?? 0) - d < 0) throw new Error('A última parcela não tem divisão suficiente para receber a diferença.')
    ultima.valor_centavos = novoUltima
    somarResponsavel(ultima.rateios, responsavel, -d)
  }
  return { parcelas: copia, rateios, valorTotal }
}

/** Grava no banco o valor da parcela ajustado para o extrato (com a diferença na última parcela). */
export async function ajustarValorParcela(despesaId: string, numero: number, novoValor: number): Promise<void> {
  const d = await buscarDespesa(despesaId)
  if (!d) throw new Error('Despesa não encontrada.')
  const { data, error } = await supabase
    .from('parcelas')
    .select('numero, valor_centavos, data_competencia, data_desembolso, mes_fatura, parcela_rateios(responsavel_id, valor_centavos)')
    .eq('despesa_id', despesaId)
    .order('numero')
  if (error) throw error
  type Linha = {
    numero: number
    valor_centavos: number
    data_competencia: DataISO
    data_desembolso: DataISO
    mes_fatura: DataISO | null
    parcela_rateios: { responsavel_id: string; valor_centavos: number }[]
  }
  const parcelas: ParcelaAjuste[] = ((data ?? []) as unknown as Linha[]).map((p) => ({
    numero: p.numero,
    valor_centavos: Number(p.valor_centavos),
    data_competencia: p.data_competencia,
    data_desembolso: p.data_desembolso,
    mes_fatura: p.mes_fatura,
    rateios: p.parcela_rateios.map((r) => ({ responsavel_id: r.responsavel_id, valor_centavos: Number(r.valor_centavos) })),
  }))
  const r = ajustarParcelas(parcelas, d.rateios.map((x) => ({ responsavel_id: x.responsavel_id, valor_centavos: Number(x.valor_centavos) })), numero, novoValor)
  if (r.valorTotal === Number(d.despesa.valor_centavos) && r.parcelas.every((p, i) => p.valor_centavos === parcelas[i].valor_centavos)) return

  const base: PayloadDespesa = despesaParaPayload(d)
  const payload: PayloadDespesa = {
    ...base,
    valor_centavos: r.valorTotal,
    rateios: r.rateios as Rateio[],
    parcelas: r.parcelas.map((p): ParcelaPayload => ({
      numero: p.numero,
      valor_centavos: p.valor_centavos,
      data_competencia: p.data_competencia,
      data_desembolso: p.data_desembolso,
      mes_fatura: p.mes_fatura,
      rateios: p.rateios as Rateio[],
    })),
  }
  await enviarDespesa(payload)
}
