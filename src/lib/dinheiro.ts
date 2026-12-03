// Valores monetários são sempre inteiros em centavos. Nunca use float para somar dinheiro.

/** Formata centavos como "R$ 1.234,56" (ou "-R$ 1,00"). */
export function formatarBRL(centavos: number, comSimbolo = true): string {
  const negativo = centavos < 0
  const abs = Math.abs(Math.trunc(centavos))
  const reais = Math.floor(abs / 100)
  const cents = abs % 100
  const reaisFmt = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const texto = `${reaisFmt},${String(cents).padStart(2, '0')}`
  return `${negativo ? '-' : ''}${comSimbolo ? 'R$ ' : ''}${texto}`
}

/**
 * Converte o texto digitado pelo usuário em centavos.
 * Aceita "12", "12,5", "12,50", "1.234,56", "1234.56", "R$ 10,00".
 * Retorna null se o texto não for um valor válido.
 */
export function parseBRL(texto: string): number | null {
  let t = texto.replace(/R\$/gi, '').replace(/\s/g, '')
  if (t === '') return null
  const negativo = t.startsWith('-')
  if (negativo) t = t.slice(1)

  const temVirgula = t.includes(',')
  if (temVirgula) {
    // Formato brasileiro: ponto é milhar, vírgula é decimal.
    t = t.replace(/\./g, '').replace(',', '.')
  } else {
    // Só pontos: se houver um único ponto seguido de 1-2 dígitos, é decimal; senão, milhar.
    const partes = t.split('.')
    if (partes.length === 2 && partes[1].length > 0 && partes[1].length <= 2) {
      // decimal
    } else {
      t = t.replace(/\./g, '')
    }
  }
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null
  const [inteiro, dec = ''] = t.split('.')
  const centavos = Number(inteiro) * 100 + Number(dec.padEnd(2, '0') || '0')
  if (!Number.isSafeInteger(centavos)) return null
  return negativo ? -centavos : centavos
}

/** Centavos para o texto do campo de edição ("1234,56", sem milhar). */
export function centavosParaInput(centavos: number): string {
  const abs = Math.abs(centavos)
  return `${centavos < 0 ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`
}

/** Converte percentual (ex.: "33,5") em número. Retorna null se inválido ou fora de 0..100. */
export function parsePercentual(texto: string): number | null {
  const t = texto.replace('%', '').replace(/\s/g, '').replace(',', '.')
  if (t === '' || !/^\d+(\.\d+)?$/.test(t)) return null
  const n = Number(t)
  if (n < 0 || n > 100) return null
  return n
}

/**
 * Ao sair do campo: um valor digitado só com inteiros ("250", "1.234") ganha ",00" ("250,00", "1234,00").
 * Valores com centavos digitados ("12,5", "12,50") e textos inválidos são mantidos como estão.
 */
export function completarCentavos(texto: string): string {
  const centavos = parseBRL(texto)
  if (centavos === null || centavos % 100 !== 0 || texto.includes(',')) return texto
  return centavosParaInput(centavos)
}

/**
 * Máscara dos campos de valor: os dígitos entram pela direita, sempre com 2 casas decimais
 * ("1" → "0,01", "12" → "0,12", "1234" → "12,34"), sem precisar digitar a vírgula.
 * Texto colado ou preenchido de uma vez ("12,5", "R$ 1.234,56", "150") é lido como valor.
 * Com permitirNegativo, um "-" em qualquer posição deixa o valor negativo.
 */
export function mascararValor(novo: string, anterior: string, permitirNegativo = false): string {
  const negativo = permitirNegativo && novo.includes('-')
  const semSinal = novo.replace(/-/g, '')
  const inseridos = semSinal.length - anterior.replace(/-/g, '').length
  let centavos: number | null = null
  if (inseridos > 1) centavos = parseBRL(semSinal)
  if (centavos === null) {
    const digitos = semSinal.replace(/\D/g, '').replace(/^0+/, '').slice(0, 13)
    centavos = digitos === '' ? null : Number(digitos)
  }
  if (centavos === null || centavos === 0) return negativo ? '-' : ''
  return `${negativo ? '-' : ''}${formatarBRL(Math.abs(centavos), false)}`
}
