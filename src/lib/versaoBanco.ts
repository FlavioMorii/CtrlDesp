// Verifica se o banco do Supabase tem todas as migrations que esta versão do app espera.
import { supabase } from './supabase'

/** Número da última migration (supabase/migrations/000N_*.sql). Atualize junto com cada migration nova. */
export const VERSAO_BANCO_ESPERADA = 30

const MIGRATIONS: Record<number, string> = {
  5: '0005_formas_pagamento.sql',
  6: '0006_excluir_cadastros.sql',
  7: '0007_versao_banco.sql',
  8: '0008_siglas.sql',
  9: '0009_nomes_unicos_outros.sql',
  10: '0010_busca_historico.sql',
  11: '0011_cartoes_titular.sql',
  12: '0012_recebimento_parcial.sql',
  13: '0013_mensagens.sql',
  14: '0014_mensagens_editar.sql',
  15: '0015_recorrentes.sql',
  16: '0016_eventos.sql',
  17: '0017_conferencias_saldo.sql',
  18: '0018_lancamentos_pendentes.sql',
  19: '0019_compra_com_vale.sql',
  20: '0020_conferencia_vinculos.sql',
  21: '0021_conferencia_ignorados.sql',
  22: '0022_recebimentos_e_log_conferencia.sql',
  23: '0023_planos_recebimento.sql',
  24: '0024_finais_vinculos_de_para_baixas.sql',
  25: '0025_conferencia_parcelas.sql',
  26: '0026_conferencia_recusas.sql',
  27: '0027_recorrentes_ajustes_do_mes.sql',
  28: '0028_planos_por_compra.sql',
  29: '0029_conferencia_arquivos_csv.sql',
  30: '0030_recarga_conta_destino.sql',
}

export interface SituacaoBanco {
  ok: boolean
  /** Arquivos que faltam rodar, em ordem. */
  faltando: string[]
}

const naoExiste = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === 'PGRST202' || e.code === 'PGRST205' || e.code === '42P01' || e.code === '42883' || /schema cache|does not exist/i.test(e.message ?? ''))

/** Descobre a versão do banco. Antes da 0007 não existe `versao_banco()`, então sonda as anteriores. */
export async function verificarBanco(): Promise<SituacaoBanco> {
  let versao: number
  const r = await supabase.rpc('versao_banco')
  if (!r.error) versao = Number(r.data)
  else if (!naoExiste(r.error)) throw r.error
  else {
    const formas = await supabase.from('formas_pagamento').select('id', { head: true, count: 'exact' })
    if (naoExiste(formas.error)) versao = 4
    else {
      const uso = await supabase.rpc('uso_cadastros')
      versao = naoExiste(uso.error) ? 5 : 6
    }
  }
  const faltando: string[] = []
  for (let v = versao + 1; v <= VERSAO_BANCO_ESPERADA; v++) faltando.push(MIGRATIONS[v] ?? `migration ${String(v).padStart(4, '0')}`)
  return { ok: faltando.length === 0, faltando }
}
