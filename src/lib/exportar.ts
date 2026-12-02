// Exportação das despesas para planilha. Gera CSV que o Excel abre direto (pt-BR:
// separador ";", vírgula decimal, BOM UTF-8 para acentos).
import { supabase } from './supabase'
import type { DataISO } from './parcelas'

export interface DespesaExport {
  id: string
  data: DataISO
  valor_centavos: number
  loja: string | null
  descricao: string | null
  qtd_parcelas: number
  grupo_id: string
  subgrupo_id: string
  forma_pagamento_id: string
  conta_id: string | null
  usuario_id: string
  despesa_rateios: { responsavel_id: string; valor_centavos: number }[]
}

const PAGINA = 1000

/** Todas as despesas no período (ou de toda a família, sem datas), lidas em páginas. */
export async function buscarDespesasParaExportar(ini: DataISO | null, fim: DataISO | null): Promise<DespesaExport[]> {
  const todas: DespesaExport[] = []
  for (let de = 0; ; de += PAGINA) {
    let q = supabase
      .from('despesas')
      .select('id, data, valor_centavos, loja, descricao, qtd_parcelas, grupo_id, subgrupo_id, forma_pagamento_id, conta_id, usuario_id, despesa_rateios(responsavel_id, valor_centavos)')
    if (ini) q = q.gte('data', ini)
    if (fim) q = q.lte('data', fim)
    const { data, error } = await q.order('data').order('id').range(de, de + PAGINA - 1)
    if (error) throw error
    const pagina = (data ?? []) as unknown as DespesaExport[]
    todas.push(...pagina)
    if (pagina.length < PAGINA) break
  }
  return todas
}

/** Campo CSV: entre aspas quando precisa, com aspas internas duplicadas. */
export function campoCsv(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** 1234,5 centavos -> "12,35" (sem símbolo, para o Excel tratar como número). */
export function reaisCsv(centavos: number): string {
  return (centavos / 100).toFixed(2).replace('.', ',')
}

/** Data ISO -> dd/mm/aaaa. */
export function dataCsv(iso: DataISO): string {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

export interface NomesExport {
  grupo: (id: string) => string
  subgrupo: (id: string) => string
  forma: (id: string) => string
  conta: (id: string | null) => string
  responsavel: (id: string) => string
  lancadoPor: (id: string) => string
}

export const CABECALHO_CSV = [
  'Data', 'Valor (R$)', 'Loja', 'Descrição', 'Grupo', 'Subgrupo', 'Forma de pagamento', 'Conta', 'Parcelas', 'Lançado por', 'Divisão (R$)',
]

/** Monta o conteúdo CSV, uma linha por despesa, em ordem de data. */
export function montarCsv(despesas: DespesaExport[], nomes: NomesExport): string {
  const linhas = despesas.map((d) => [
    dataCsv(d.data),
    reaisCsv(Number(d.valor_centavos)),
    d.loja ?? '',
    d.descricao ?? '',
    nomes.grupo(d.grupo_id),
    nomes.subgrupo(d.subgrupo_id),
    nomes.forma(d.forma_pagamento_id),
    nomes.conta(d.conta_id),
    d.qtd_parcelas > 1 ? `${d.qtd_parcelas}x` : '1x',
    nomes.lancadoPor(d.usuario_id),
    d.despesa_rateios.map((r) => `${nomes.responsavel(r.responsavel_id)}: ${reaisCsv(Number(r.valor_centavos))}`).join(' | '),
  ])
  return [CABECALHO_CSV, ...linhas].map((l) => l.map(campoCsv).join(';')).join('\r\n') + '\r\n'
}

/** Baixa o arquivo no navegador (CSV com BOM para o Excel reconhecer o UTF-8). */
export function baixarCsv(nomeArquivo: string, conteudo: string) {
  const blob = new Blob(['﻿', conteudo], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Despesas pelos ids (ex.: as que aparecem na lista filtrada da tela). */
export async function buscarDespesasPorIds(ids: string[]): Promise<DespesaExport[]> {
  const todas: DespesaExport[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from('despesas')
      .select('id, data, valor_centavos, loja, descricao, qtd_parcelas, grupo_id, subgrupo_id, forma_pagamento_id, conta_id, usuario_id, despesa_rateios(responsavel_id, valor_centavos)')
      .in('id', ids.slice(i, i + 200))
      .order('data')
      .order('id')
    if (error) throw error
    todas.push(...((data ?? []) as unknown as DespesaExport[]))
  }
  return todas
}
