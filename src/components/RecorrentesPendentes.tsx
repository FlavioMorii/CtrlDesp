import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { centavosParaInput, parseBRL } from '../lib/dinheiro'
import type { CtxFormas } from '../lib/despesa'
import { definirOcultarNaoVencidas, ocultarNaoVencidas } from '../lib/prefs'
import type { DataISO } from '../lib/parcelas'
import { mensagemErro } from '../lib/supabase'
import CampoValor from './CampoValor'
import {
  confirmarOcorrencia, dataDaOcorrencia, payloadDeOcorrencia, pularOcorrencia, removerAjusteMes, salvarAjusteMes, ultimoValorConfirmado,
  type AjusteMes, type MesResolvido, type Recorrente,
} from '../lib/recorrentes'

interface Props {
  mes: DataISO
  hoje: DataISO
  pendentes: Recorrente[]
  resolvidos: MesResolvido[]
  /** Valores ajustados neste mês, sem confirmar o mês. */
  ajustes: AjusteMes[]
  ctx: CtxFormas
  padraoId: string | null
  online: boolean
}

/**
 * Recorrências do mês aguardando confirmação, em lista compacta.
 * Valor e data podem ser ajustados antes de confirmar. Pode-se ocultar as que ainda não venceram.
 */
export default function RecorrentesPendentes({ mes, hoje, pendentes, resolvidos, ajustes, ctx, padraoId, online }: Props) {
  const qc = useQueryClient()
  // Ajustes digitados, por recorrência. Sem ajuste, valem o valor do cadastro e a data prevista.
  const [valores, setValores] = useState<Record<string, string>>({})
  const [datas, setDatas] = useState<Record<string, DataISO>>({})
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [aberta, setAberta] = useState(false)
  const [ocultar, setOcultar] = useState(ocultarNaoVencidas)

  if (pendentes.length === 0) return null

  // Previsto = dia do cadastro dentro do mês. "Vencida" quando esse dia já chegou.
  const vencida = (r: Recorrente) => dataDaOcorrencia(r, mes) <= hoje
  // Ordenadas pela data prevista de pagamento (e depois pelo nome).
  const visiveis = (ocultar ? pendentes.filter(vencida) : pendentes)
    .slice()
    .sort((a, b) => dataDaOcorrencia(a, mes).localeCompare(dataDaOcorrencia(b, mes)) || a.nome.localeCompare(b.nome, 'pt-BR'))
  const ocultas = pendentes.length - visiveis.length

  const ajusteDo = (r: Recorrente) => ajustes.find((a) => a.recorrente_id === r.id && a.mes === mes)
  const valorInicial = (r: Recorrente) =>
    // Começa com o ajuste do mês, se houver; senão, com o valor cadastrado (fixa ou variável). Muda-se mês a mês.
    valores[r.id] ?? (ajusteDo(r) ? centavosParaInput(ajusteDo(r)!.valor_centavos) : centavosParaInput(r.valor_centavos))

  // Salva o valor deste mês, sem confirmar a despesa (ela só entra no total do mês ao ser paga).
  async function salvarValorDoMes(rec: Recorrente) {
    setErro(null)
    const valor = parseBRL(valorInicial(rec))
    if (valor === null || valor <= 0) return setErro(`Informe um valor válido para "${rec.nome}".`)
    setOcupado(rec.id)
    try {
      await salvarAjusteMes(rec.id, mes, valor)
      setValores((v) => { const n = { ...v }; delete n[rec.id]; return n })
      await atualizar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(null)
    }
  }

  // Volta o mês ao valor do cadastro.
  async function voltarValorDoCadastro(rec: Recorrente) {
    setErro(null)
    setOcupado(rec.id)
    try {
      await removerAjusteMes(rec.id, mes)
      setValores((v) => { const n = { ...v }; delete n[rec.id]; return n })
      await atualizar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(null)
    }
  }
  const dataInicial = (r: Recorrente) => datas[r.id] ?? dataDaOcorrencia(r, mes)

  // A data ajustada não pode sair do mês confirmado.
  const ultimoDia = (() => {
    const [a, m] = mes.split('-').map(Number)
    return `${a}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`
  })()

  async function atualizar() {
    await qc.invalidateQueries({ queryKey: ['recorrentes'] })
    await qc.invalidateQueries({ queryKey: ['parcelas'] })
  }

  async function confirmar(rec: Recorrente) {
    setErro(null)
    const valor = parseBRL(valorInicial(rec))
    if (valor === null || valor <= 0) return setErro(`Informe o valor de "${rec.nome}" neste mês.`)
    const data = dataInicial(rec)
    const r = payloadDeOcorrencia(rec, mes, valor, padraoId, ctx, data)
    if (!r.ok) return setErro(`${rec.nome}: ${r.erro}`)
    setOcupado(rec.id)
    try {
      await confirmarOcorrencia(rec, mes, r.payload, valor)
      // Limpa os ajustes desta recorrência (volta ao valor e à data previstos).
      setValores((v) => { const n = { ...v }; delete n[rec.id]; return n })
      setDatas((d) => { const n = { ...d }; delete n[rec.id]; return n })
      await atualizar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(null)
    }
  }

  async function pular(rec: Recorrente) {
    setErro(null)
    setOcupado(rec.id)
    try {
      await pularOcorrencia(rec.id, mes)
      await atualizar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(null)
    }
  }

  function trocarOcultar(v: boolean) {
    setOcultar(v)
    definirOcultarNaoVencidas(v)
  }

  return (
    <section className="rounded-lg border border-violet-200 bg-violet-50/40 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setAberta((v) => !v)} className="font-semibold text-violet-900" aria-expanded={aberta}>
          Recorrentes para confirmar ({visiveis.length}{ocultas > 0 ? ` · ${ocultas} ocultas` : ''}) {aberta ? '▲' : '▼'}
        </button>
        <label className="flex items-center gap-1.5 text-xs text-slate-700">
          <input type="checkbox" checked={ocultar} onChange={(e) => trocarOcultar(e.target.checked)} />
          Ocultar as que ainda não venceram
        </label>
      </div>

      {aberta && (
        <div className="mt-2 space-y-2">
          {erro && <p className="text-xs text-red-700">{erro}</p>}
          {!online && <p className="text-xs text-slate-600">Confirmar exige conexão.</p>}
          {visiveis.length === 0 && <p className="text-xs text-slate-500">Nenhuma recorrência para mostrar agora.</p>}
          <ul className="divide-y divide-violet-100">
            {visiveis.map((r) => {
              const sugestao = ultimoValorConfirmado(resolvidos, r.id)
              const ocupadoAqui = ocupado === r.id
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
                  <span className="min-w-0 flex-1 basis-32">
                    <span className="block truncate font-medium">{r.nome}</span>
                    <span className="block text-xs text-slate-500">{r.tipo === 'fixo' ? 'fixo' : 'variável'}{!vencida(r) ? ' · ainda não venceu' : ''}</span>
                  </span>
                  <input
                    type="date"
                    min={mes}
                    max={ultimoDia}
                    className="campo w-32 py-0.5 text-xs"
                    aria-label={`Data de ${r.nome}`}
                    value={dataInicial(r)}
                    onChange={(e) => setDatas((d) => ({ ...d, [r.id]: e.target.value }))}
                  />
                  <CampoValor
                    className="campo w-24 py-0.5 text-right text-sm tabular-nums"
                    placeholder={sugestao ? centavosParaInput(sugestao) : '0,00'}
                    aria-label={`Valor de ${r.nome} neste mês`}
                    value={valorInicial(r)}
                    onValor={(t) => setValores((v) => ({ ...v, [r.id]: t }))}
                  />
                  {valores[r.id] !== undefined && parseBRL(valores[r.id]) !== null && parseBRL(valores[r.id]) !== ajusteDo(r)?.valor_centavos && (
                    <button className="btn-secundario px-2 py-0.5 text-xs" disabled={!online || ocupadoAqui} onClick={() => salvarValorDoMes(r)}>
                      Salvar valor do mês
                    </button>
                  )}
                  {ajusteDo(r) && valores[r.id] === undefined && (
                    <button className="text-xs text-slate-600 underline disabled:opacity-40" disabled={!online || ocupadoAqui} onClick={() => voltarValorDoCadastro(r)}>
                      voltar ao cadastro
                    </button>
                  )}
                  <button className="btn-primario px-2 py-0.5 text-xs" disabled={!online || ocupadoAqui} onClick={() => confirmar(r)}>
                    {ocupadoAqui ? '…' : 'Confirmar'}
                  </button>
                  <button className="text-xs text-slate-600 underline disabled:opacity-40" disabled={!online || ocupadoAqui} onClick={() => pular(r)}>
                    pular
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
