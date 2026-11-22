// Divisão da despesa entre responsáveis (ESPECIFICACAO.md §6).

export interface EntradaDivisao {
  responsavelId: string
  modo: 'valor' | 'percentual'
  /** Centavos (modo "valor") ou percentual 0..100 (modo "percentual"). */
  quantia: number
}

export interface Rateio {
  responsavel_id: string
  valor_centavos: number
}

export type ResultadoRateio = { ok: true; rateios: Rateio[] } | { ok: false; erro: string }

/** Converte um percentual em centavos, arredondando para o centavo mais próximo. */
export function percentualEmCentavos(totalCentavos: number, percentual: number): number {
  return Math.round((totalCentavos * percentual) / 100)
}

/**
 * Calcula o rateio da despesa. O restante (total − divisões) fica com o responsável padrão.
 * O responsável padrão vai sempre por último na lista, para que a sobra de centavos dos
 * demais caia na 1ª parcela em `ratearParcelas`.
 */
export function calcularRateio(
  totalCentavos: number,
  responsavelPadraoId: string,
  divisoes: EntradaDivisao[],
): ResultadoRateio {
  if (!Number.isInteger(totalCentavos) || totalCentavos <= 0) return { ok: false, erro: 'Informe o valor da despesa.' }
  const vistos = new Set<string>()
  const rateios: Rateio[] = []
  let soma = 0
  for (const d of divisoes) {
    if (!d.responsavelId) return { ok: false, erro: 'Escolha o responsável de cada divisão.' }
    if (d.responsavelId === responsavelPadraoId)
      return { ok: false, erro: 'O responsável padrão já fica com o restante; não o adicione na divisão.' }
    if (vistos.has(d.responsavelId)) return { ok: false, erro: 'Um responsável aparece mais de uma vez na divisão.' }
    vistos.add(d.responsavelId)
    let valor: number
    if (d.modo === 'percentual') {
      if (!(d.quantia > 0 && d.quantia <= 100)) return { ok: false, erro: 'Percentual deve estar entre 0 e 100.' }
      valor = percentualEmCentavos(totalCentavos, d.quantia)
    } else {
      if (!Number.isInteger(d.quantia) || d.quantia <= 0) return { ok: false, erro: 'Informe o valor de cada divisão.' }
      valor = d.quantia
    }
    if (valor <= 0) return { ok: false, erro: 'Uma divisão ficou com valor zero.' }
    soma += valor
    rateios.push({ responsavel_id: d.responsavelId, valor_centavos: valor })
  }
  if (soma > totalCentavos) return { ok: false, erro: 'A soma da divisão é maior que o valor total.' }
  const restante = totalCentavos - soma
  if (restante > 0) rateios.push({ responsavel_id: responsavelPadraoId, valor_centavos: restante })
  return { ok: true, rateios }
}

/**
 * Distribui os rateios da despesa por parcela, proporcionalmente, de forma que:
 *  - a soma de cada parcela é exatamente o valor da parcela;
 *  - a soma de cada responsável em todas as parcelas é exatamente o valor dele.
 * Método: parte inteira da proporção e, depois, os centavos que sobram são distribuídos
 * pelo método do canto noroeste (da 1ª parcela em diante, na ordem dos rateios).
 * Retorna uma lista por parcela, na mesma ordem de `rateios`, omitindo valores zero.
 */
export function ratearParcelas(valoresParcelas: number[], rateios: Rateio[]): Rateio[][] {
  const total = valoresParcelas.reduce((s, v) => s + v, 0)
  const totalRateios = rateios.reduce((s, r) => s + r.valor_centavos, 0)
  if (total !== totalRateios) throw new Error('Soma dos rateios difere do valor da despesa')

  const T = BigInt(total)
  const matriz = valoresParcelas.map((p) =>
    rateios.map((r) => Number((BigInt(p) * BigInt(r.valor_centavos)) / T)),
  )
  const faltaLinha = valoresParcelas.map((p, i) => p - matriz[i].reduce((s, v) => s + v, 0))
  const faltaColuna = rateios.map((r, j) => r.valor_centavos - matriz.reduce((s, linha) => s + linha[j], 0))

  let i = 0
  let j = 0
  while (i < valoresParcelas.length && j < rateios.length) {
    const q = Math.min(faltaLinha[i], faltaColuna[j])
    matriz[i][j] += q
    faltaLinha[i] -= q
    faltaColuna[j] -= q
    if (faltaLinha[i] === 0) i++
    else j++
  }

  return matriz.map((linha) =>
    linha
      .map((v, j2) => ({ responsavel_id: rateios[j2].responsavel_id, valor_centavos: v }))
      .filter((r) => r.valor_centavos > 0),
  )
}
