// Despesas recorrentes: cadastro + ocorrências mensais pendentes (calculadas, não gravadas).
import { useQuery } from '@tanstack/react-query'
import { formVazio, montarPayload, type CtxFormas, type DivisaoForm, type FormDespesa, type ResultadoPayload } from './despesa'
import { centavosParaInput, parsePercentual } from './dinheiro'
import { hojeISO, parseISO, primeiroDiaDoMes, toISO, ultimoDiaDoMes, type DataISO } from './parcelas'
import { supabase } from './supabase'
import { enviarDespesa } from './sync'
import { novoUUID } from './uuid'
import type { PayloadDespesa } from './tipos'

/** Dados do lançamento guardados no cadastro (divisão sempre em percentual, para acompanhar o valor). */
export interface ModeloRecorrente {
  formaId: string | null
  contaId: string | null
  grupoId: string | null
  subgrupoId: string | null
  loja: string
  descricao: string
  divisoes: { responsavelId: string; percentual: number }[]
}

export interface Recorrente {
  id: string
  nome: string
  tipo: 'fixo' | 'variavel'
  valor_centavos: number
  dia_do_mes: number
  inicio: DataISO
  fim: DataISO | null
  ativo: boolean
  modelo: ModeloRecorrente
}

export interface MesResolvido {
  recorrente_id: string
  mes: DataISO
  status: 'confirmada' | 'pulada'
  despesa_id: string | null
  valor_centavos: number | null
}

/** Chave única de uma ocorrência (recorrência + mês). */
export const chaveOcorrencia = (recorrenteId: string, mes: DataISO) => `${recorrenteId}|${mes}`

/** Primeiro dia de um mês, a partir de qualquer data do mês. */
export const mesDe = (data: DataISO): DataISO => primeiroDiaDoMes(data)

/** Data em que a ocorrência cai dentro do mês (dia 31 em fevereiro vira 28/29). */
export function dataDaOcorrencia(rec: Pick<Recorrente, 'dia_do_mes'>, mes: DataISO): DataISO {
  const { a, m } = parseISO(mes)
  return toISO(a, m, Math.min(rec.dia_do_mes, ultimoDiaDoMes(a, m)))
}

/**
 * Recorrências que ainda precisam ser resolvidas (confirmar ou pular) no mês.
 * Só meses até o mês atual: meses futuros aparecem quando chegarem.
 */
export function pendentesDoMes(recorrentes: Recorrente[], resolvidos: MesResolvido[], mes: DataISO, hoje: DataISO = hojeISO()): Recorrente[] {
  if (mes > mesDe(hoje)) return []
  const feitos = new Set(resolvidos.map((r) => chaveOcorrencia(r.recorrente_id, r.mes)))
  return recorrentes.filter(
    (r) => r.ativo && r.inicio <= mes && (r.fim === null || r.fim >= mes) && !feitos.has(chaveOcorrencia(r.id, mes)),
  )
}

/** Modelo a partir do formulário. Divisão em valor fixo não é aceita: precisa ser percentual. */
export function modeloDeForm(form: FormDespesa): { ok: true; modelo: ModeloRecorrente } | { ok: false; erro: string } {
  const divisoes: ModeloRecorrente['divisoes'] = []
  for (const d of form.divisoes) {
    if (d.modo !== 'percentual') return { ok: false, erro: 'Na recorrência, a divisão com terceiros deve ser em percentual.' }
    const pct = parsePercentual(d.texto)
    if (!d.responsavelId || pct === null || pct <= 0) return { ok: false, erro: 'Informe o percentual de cada divisão.' }
    divisoes.push({ responsavelId: d.responsavelId, percentual: pct })
  }
  return {
    ok: true,
    modelo: {
      formaId: form.formaId,
      contaId: form.contaId,
      grupoId: form.grupoId,
      subgrupoId: form.subgrupoId,
      loja: form.loja,
      descricao: form.descricao,
      divisoes,
    },
  }
}

/** Formulário de lançamento a partir do cadastro, para um mês e um valor. */
export function formDeRecorrente(rec: Recorrente, mes: DataISO, valorCentavos: number, responsavelPadraoId: string | null, data?: DataISO): FormDespesa {
  const m = rec.modelo
  const divisoes: DivisaoForm[] = m.divisoes.map((d) => ({ responsavelId: d.responsavelId, modo: 'percentual', texto: String(d.percentual).replace('.', ',') }))
  return {
    ...formVazio(novoUUID(), m.formaId, m.contaId, responsavelPadraoId),
    data: data ?? dataDaOcorrencia(rec, mes),
    valorTexto: centavosParaInput(valorCentavos),
    grupoId: m.grupoId,
    subgrupoId: m.subgrupoId,
    loja: m.loja,
    descricao: m.descricao,
    divisoes,
  }
}

/** Monta o lançamento de uma ocorrência (mesmas regras de qualquer despesa). */
export function payloadDeOcorrencia(rec: Recorrente, mes: DataISO, valorCentavos: number, responsavelPadraoId: string | null, ctx: CtxFormas, data?: DataISO): ResultadoPayload {
  // A data ajustada precisa cair no mês da ocorrência (a fatura e o mês confirmado dependem disso).
  if (data && mesDe(data) !== mes) return { ok: false, erro: 'A data precisa estar no mês que está sendo confirmado.' }
  return montarPayload(formDeRecorrente(rec, mes, valorCentavos, responsavelPadraoId, data), ctx)
}

// ----- Acesso aos dados -----------------------------------------------------------------

const COLUNAS = 'id, nome, tipo, valor_centavos, dia_do_mes, inicio, fim, ativo, modelo'

export function useRecorrentes() {
  return useQuery({
    queryKey: ['recorrentes'],
    queryFn: async () => {
      const [a, b] = await Promise.all([
        supabase.from('recorrentes').select(COLUNAS).order('nome'),
        supabase.from('recorrentes_meses').select('recorrente_id, mes, status, despesa_id, valor_centavos'),
      ])
      if (a.error) throw a.error
      if (b.error) throw b.error
      return {
        recorrentes: (a.data ?? []).map((r) => ({ ...r, valor_centavos: Number(r.valor_centavos) })) as Recorrente[],
        resolvidos: (b.data ?? []).map((r) => ({ ...r, valor_centavos: r.valor_centavos === null ? null : Number(r.valor_centavos) })) as MesResolvido[],
      }
    },
  })
}

export interface DadosRecorrente {
  nome: string
  tipo: 'fixo' | 'variavel'
  valor_centavos: number
  dia_do_mes: number
  inicio: DataISO
  modelo: ModeloRecorrente
}

export async function salvarRecorrente(id: string | null, dados: DadosRecorrente): Promise<void> {
  if (id) {
    const { error } = await supabase.from('recorrentes').update({ ...dados, atualizado_em: new Date().toISOString() }).eq('id', id)
    if (error) throw error
  } else {
    const { error } = await supabase.from('recorrentes').insert(dados)
    if (error) throw error
  }
}

export async function definirAtivo(id: string, ativo: boolean): Promise<void> {
  const { error } = await supabase.from('recorrentes').update({ ativo }).eq('id', id)
  if (error) throw error
}

/** Encerra depois do mês atual: não aparecem mais meses novos. */
export async function encerrarRecorrente(id: string, mesAtual: DataISO): Promise<void> {
  const { a, m } = parseISO(mesAtual)
  const anterior = toISO(m === 1 ? a - 1 : a, m === 1 ? 12 : m - 1, 1)
  const { error } = await supabase.from('recorrentes').update({ fim: anterior }).eq('id', id)
  if (error) throw error
}

export async function excluirRecorrente(id: string): Promise<void> {
  const { error } = await supabase.from('recorrentes').delete().eq('id', id)
  if (error) throw error
}

/** Confirma a ocorrência: grava a despesa (idempotente pelo id) e marca o mês como confirmado. */
export async function confirmarOcorrencia(rec: Recorrente, mes: DataISO, payload: PayloadDespesa, valorCentavos: number): Promise<void> {
  await enviarDespesa(payload)
  const { error } = await supabase.from('recorrentes_meses').upsert({
    recorrente_id: rec.id,
    mes,
    status: 'confirmada',
    despesa_id: payload.id,
    valor_centavos: valorCentavos,
  })
  if (error) throw error
}

export async function pularOcorrencia(recorrenteId: string, mes: DataISO): Promise<void> {
  const { error } = await supabase.from('recorrentes_meses').upsert({ recorrente_id: recorrenteId, mes, status: 'pulada' })
  if (error) throw error
}

/** Último valor confirmado de cada recorrência (sugestão para as variáveis). */
export function ultimoValorConfirmado(resolvidos: MesResolvido[], recorrenteId: string): number | null {
  const confirmados = resolvidos
    .filter((r) => r.recorrente_id === recorrenteId && r.status === 'confirmada' && r.valor_centavos !== null)
    .sort((a, b) => b.mes.localeCompare(a.mes))
  return confirmados[0]?.valor_centavos ?? null
}


