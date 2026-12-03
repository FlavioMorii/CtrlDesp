// Leitura local de mensagens de bancos (SMS/WhatsApp). Só expressões regulares: nada sai do aparelho.
import { centavosParaInput, parseBRL } from './dinheiro'
import { parseISO, toISO, type DataISO } from './parcelas'
import { contaDoFinal } from './cartoes'
import { lojaDoDePara, type DePara } from './deParaLojas'

export type FormaPalavra = 'pix' | 'credito' | 'debito' | 'boleto' | 'dinheiro'

export interface AnaliseMensagem {
  valorCentavos: number | null
  data: DataISO | null
  loja: string | null
  ultimosDigitos: string | null
  forma: FormaPalavra | null
  /** Número de parcelas ("em 6 vezes"); null se não citado. */
  parcelas: number | null
  /** Mensagem de saldo/extrato, não de compra: não sugere lançamento. */
  ehSaldo: boolean
}

const adiarDias = (iso: DataISO, dias: number): DataISO => {
  const { a, m, d } = parseISO(iso)
  const t = new Date(Date.UTC(a, m - 1, d + dias))
  return toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

export function analisarMensagem(texto: string, hoje: DataISO): AnaliseMensagem {
  const t = texto.replace(/\s+/g, ' ').trim()
  const tl = t.toLowerCase()

  // Saldo/extrato: sem palavras de compra ou pagamento.
  const ehSaldo = /saldo|dispon[ií]vel|extrato/.test(tl) && !/compra|aprovad|pagamento|pix|debitad|transfer/.test(tl)

  // Valor: o primeiro "R$ 1.234,56" da mensagem.
  const mValor = /R\$\s?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:,\d{2})?)/i.exec(t)
  const valorCentavos = mValor ? parseBRL(mValor[1]) : null
  // A loja vem depois do valor (evita confundir "em 6 vezes" com "em LOJA").
  const resto = mValor ? t.slice(mValor.index + mValor[0].length) : t

  // Data: "dd/mm", "dd/mm/aa" ou "dd/mm/aaaa"; "hoje" e "ontem".
  let data: DataISO | null = null
  const mData = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/.exec(t)
  if (mData) {
    const ano0 = parseISO(hoje).a
    let ano = mData[3] ? Number(mData[3]) : ano0
    if (ano < 100) ano += 2000
    const dia = Number(mData[1])
    const mes = Number(mData[2])
    if (dia >= 1 && dia <= 31 && mes >= 1 && mes <= 12) data = toISO(ano, mes, dia)
  } else if (/\bhoje\b/.test(tl)) {
    data = hoje
  } else if (/\bontem\b/.test(tl)) {
    data = adiarDias(hoje, -1)
  }

  // Últimos 4 dígitos do cartão: "final 1234", "terminado em 1234", "****1234", "xxxx1234".
  const mCartao = /(?:final|terminad[oa] em|\*{2,}|x{2,})\s*\*{0,}\s*(\d{4})\b/i.exec(t)
  const ultimosDigitos = mCartao ? mCartao[1] : null

  // Loja: o texto depois de " em " (ou "no"/"na" de estabelecimento), até data, hora, valor ou fim.
  let loja: string | null = null
  const reLoja = /\b(?:em|estabelecimento)\s+(?!\d{1,2}\/)([^\n]+?)(?=\s+(?:em\s+)?\d{1,2}\/\d{1,2}|\s+\d{1,2}:\d{2}|\s+R\$|\s+às\b|\s+as\s+\d|\s+dia\b|\.\s|\.$|$)/i
  const mLoja = reLoja.exec(resto) ?? reLoja.exec(t)
  if (mLoja) {
    const candidato = mLoja[1].replace(/[.,;:\s]+$/, '').trim()
    if (candidato.length >= 2 && candidato.length <= 60 && !/^\d/.test(candidato)) loja = candidato
  }

  // Forma de pagamento citada na mensagem.
  let forma: FormaPalavra | null = null
  if (/\bpix\b/.test(tl)) forma = 'pix'
  else if (/cr[ée]dito/.test(tl)) forma = 'credito'
  else if (/d[ée]bito/.test(tl)) forma = 'debito'
  else if (/boleto/.test(tl)) forma = 'boleto'
  else if (/dinheiro/.test(tl)) forma = 'dinheiro'
  else if (/cart[ãa]o/.test(tl)) forma = 'credito'

  const mParc = /\bem\s+(\d{1,2})\s+vezes\b/i.exec(t)
  const parcelas = mParc ? Number(mParc[1]) : null

  return { valorCentavos, data, loja, ultimosDigitos, forma, parcelas, ehSaldo }
}

export interface CadastrosMensagem {
  formas: { id: string; nome: string; tipo: string }[]
  contas: { id: string; nome: string; forma_pagamento_id: string; ultimos_digitos?: string | null; finais_extras?: string[] | null }[]
}

export interface SugestaoLancamento {
  valorTexto: string
  data: DataISO
  /** Fatura da 1ª parcela, quando a sugestão vem de um extrato (já desloca a parcela n para a fatura certa). */
  primeiraFatura?: DataISO | null
  loja: string
  formaId: string | null
  contaId: string | null
  /** Número de parcelas sugerido (1 se não citado). */
  parcelas: number
  /** Avisos para o usuário conferir (ex.: cartão não encontrado). */
  avisos: string[]
  /** Texto da loja como veio do banco, antes do de-para (para aprender quando o usuário trocar o nome). */
  lojaOrigem?: string | null
}

/** Transforma a leitura em sugestão de lançamento, casando cartão e forma com os cadastros. */
export function sugerirLancamento(texto: string, hoje: DataISO, cad: CadastrosMensagem, dePara?: DePara): SugestaoLancamento | { erro: string } {
  const a = analisarMensagem(texto, hoje)
  if (a.ehSaldo) return { erro: 'Parece uma mensagem de saldo, não de compra.' }
  if (a.valorCentavos === null) return { erro: 'Não encontrei um valor (R$) na mensagem.' }

  const avisos: string[] = []
  const conta = contaDoFinal(cad.contas, a.ultimosDigitos)
  if (a.ultimosDigitos && !conta) avisos.push(`Nenhum cartão cadastrado com os últimos dígitos ${a.ultimosDigitos}. Escolha a forma e o cartão.`)

  let formaId: string | null = conta?.forma_pagamento_id ?? null
  if (!formaId && a.forma) {
    const f = cad.formas.find((x) => (a.forma === 'credito' ? x.tipo === 'credito' : x.nome.toLowerCase().includes(a.forma!)))
    formaId = f?.id ?? null
  }
  if (!formaId) avisos.push('Não consegui identificar a forma de pagamento.')
  if (!a.data) avisos.push('Data não encontrada: conferir.')
  if (!a.loja) avisos.push('Loja não encontrada: preencher.')

  return {
    valorTexto: centavosParaInput(a.valorCentavos),
    data: a.data ?? hoje,
    loja: lojaDoDePara(dePara, a.loja) ?? a.loja ?? '',
    lojaOrigem: a.loja,
    formaId,
    contaId: conta?.id ?? null,
    parcelas: a.parcelas ?? 1,
    avisos,
  }
}
