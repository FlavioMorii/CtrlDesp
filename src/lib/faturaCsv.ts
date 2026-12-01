// Leitura do CSV da fatura (cartão) exportado pelo banco, para conferir com os lançamentos do app.
// Separador ";", valores "R$ 1.234,56", datas dd/mm/aaaa. A codificação (Windows-1252) é tratada em decodificarArquivo.
import { parseBRL } from './dinheiro'
import { normalizarTexto } from './busca'
import type { DataISO } from './parcelas'

export interface CartaoFatura {
  final: string
  valorCentavos: number | null
  vencimento: DataISO | null
}

export interface LancamentoFatura {
  data: DataISO
  descricao: string
  /** Número da parcela e total, quando é compra parcelada. */
  parcela: { numero: number; total: number } | null
  valorCentavos: number
  titularidade: string
  portador: string
  final: string
}

export interface FaturaCsv {
  /** Primeiro dia do mês da fatura (ex.: "2027-01-01"), quando o cabeçalho traz o mês. */
  mesFatura: DataISO | null
  /** Mês do vencimento (1º dia): é o mês em que o app lança as parcelas desta fatura. Pode diferir do título (ex.: "Fechada - Novembro" vence em dezembro). */
  mesVencimento: DataISO | null
  cartoes: CartaoFatura[]
  lancamentos: LancamentoFatura[]
  /** Subtotal informado pelo banco no fim da lista. */
  subtotalCentavos: number | null
}

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const DATA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/

function dataIso(texto: string): DataISO | null {
  const m = DATA_BR.exec(texto.trim())
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

function ultimosDigitos(texto: string): string {
  return texto.replace(/\D/g, '').slice(-4)
}

/** Lê o texto do CSV. Tenta UTF-8 e, se falhar, Windows-1252 (padrão dos bancos brasileiros). */
export function decodificarArquivo(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

export function lerFaturaCsv(texto: string): FaturaCsv {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.split(';').map((c) => c.trim()))
  let mesFatura: DataISO | null = null
  const cartoes: CartaoFatura[] = []
  let subtotal: number | null = null
  const lancamentos: LancamentoFatura[] = []

  // Cabeçalho da fatura: "Fatura Aberta - Janeiro/2027".
  for (const campos of linhas) {
    for (const c of campos) {
      const m = /^fatura.*?-\s*([a-zç]+)\s*\/\s*(\d{4})/i.exec(normalizarTexto(c))
      if (m && !mesFatura) {
        const mes = MESES.indexOf(m[1].normalize('NFD').replace(/[̀-ͯ]/g, ''))
        if (mes >= 0) mesFatura = `${m[2]}-${String(mes + 1).padStart(2, '0')}-01`
      }
    }
  }

  // Cartões: linha com "final NNNN" (resumo, antes da lista de lançamentos).
  for (const campos of linhas) {
    const textoCartao = campos.find((c) => /final\s+\d{4}/i.test(c))
    if (!textoCartao) continue
    const final = ultimosDigitos(/final\s+\d{4}/i.exec(textoCartao)![0])
    const valor = campos.find((c) => /^R\$/.test(c))
    const venc = campos.map(dataIso).find((d) => d !== null) ?? null
    cartoes.push({ final, valorCentavos: valor ? parseBRL(valor) : null, vencimento: venc })
  }

  // Lista de lançamentos: cabeçalho com "Data" e "Lançamento"; as colunas são lidas pelo nome.
  const idxCabecalho = linhas.findIndex((campos) => {
    const nomes = campos.map((c) => normalizarTexto(c))
    return nomes.includes('data') && nomes.some((n) => n.startsWith('lancamento'))
  })
  if (idxCabecalho >= 0) {
    const nomes = linhas[idxCabecalho].map((c) => normalizarTexto(c))
    const col = (nome: string) => nomes.findIndex((n) => n === nome)
    const iData = col('data')
    const iLanc = nomes.findIndex((n) => n.startsWith('lancamento'))
    const iParc = col('parcelamento')
    const iValor = col('valor')
    const iTitular = col('titularidade')
    const iNome = col('nome')
    const iNumero = nomes.findIndex((n) => n.startsWith('numero do cartao'))

    for (const campos of linhas.slice(idxCabecalho + 1)) {
      const data = dataIso(campos[iData] ?? '')
      if (!data) break
      const parc = /Parcela\s+(\d+)\s+de\s+(\d+)/i.exec(campos[iParc] ?? '')
      lancamentos.push({
        data,
        descricao: campos[iLanc] ?? '',
        parcela: parc ? { numero: Number(parc[1]), total: Number(parc[2]) } : null,
        valorCentavos: parseBRL(campos[iValor] ?? '') ?? 0,
        titularidade: campos[iTitular] ?? '',
        portador: campos[iNome] ?? '',
        final: ultimosDigitos(campos[iNumero] ?? ''),
      })
    }
  }

  for (const campos of linhas) {
    if (campos.some((c) => /^subtotal/i.test(c))) {
      const valor = campos.find((c) => /^R\$/.test(c))
      subtotal = valor ? parseBRL(valor) : null
    }
  }

  const venc = cartoes.find((c) => c.vencimento)?.vencimento ?? null
  const mesVencimento = venc ? `${venc.slice(0, 7)}-01` : null
  return { mesFatura, mesVencimento, cartoes, lancamentos, subtotalCentavos: subtotal }
}
