// Compras pagas em mais de uma forma (ex.: parte no cartão e parte em vale-presente) são duas despesas
// ligadas pelo mesmo compra_id. Na listagem, as partes que aparecem juntas viram uma linha só.

interface ComCompra {
  despesa: { compra_id?: string | null }
}

/** Junta os grupos (uma despesa cada) que pertencem à mesma compra. A ordem dos grupos é mantida. */
export function unirPartesDaCompra<T extends ComCompra>(grupos: T[][]): T[][] {
  const porCompra = new Map<string, T[]>()
  const resultado: T[][] = []
  for (const g of grupos) {
    const compra = g[0]?.despesa.compra_id
    if (!compra) {
      resultado.push(g)
      continue
    }
    const existente = porCompra.get(compra)
    if (existente) existente.push(...g)
    else {
      const unido = [...g]
      porCompra.set(compra, unido)
      resultado.push(unido)
    }
  }
  return resultado
}
