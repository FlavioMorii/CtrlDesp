import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCadastros } from '../lib/cadastros'
import { conferir, consumoDaConta, salvarConferencia, transferenciasNoPeriodo, ultimaConferencia } from '../lib/conferencia'
import { formatarBRL, parseBRL, centavosParaInput } from '../lib/dinheiro'
import { formatarData, hojeISO, type DataISO } from '../lib/parcelas'
import { useOnline } from '../lib/online'
import { mensagemErro } from '../lib/supabase'

/** Conferência do saldo da tag (ou de qualquer conta) contra o extrato. */
export default function Conferencia() {
  const cad = useCadastros()
  const online = useOnline()
  const qc = useQueryClient()
  const contas = cad.contas.filter((c) => c.ativa)
  const [contaEscolhida, setContaEscolhida] = useState<string | null>(null)
  const contaId = contaEscolhida ?? contas.find((c) => /tag/i.test(c.nome))?.id ?? contas[0]?.id ?? null
  const [data, setData] = useState<DataISO>(hojeISO())
  const [saldoTexto, setSaldoTexto] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const ultima = useQuery({
    queryKey: ['conferencia-ultima', contaId],
    queryFn: () => ultimaConferencia(contaId!),
    enabled: !!contaId && online,
  })
  const base = ultima.data
  const saldoInformado = parseBRL(saldoTexto)
  const grupoIds = cad.grupos.filter((g) => g.conta_como_gasto === false).map((g) => g.id)

  const consumo = useQuery({
    queryKey: ['conferencia-consumo', contaId, base?.data, data],
    queryFn: () => consumoDaConta(contaId!, base!.data, data),
    enabled: !!contaId && !!base && data > base.data && online,
  })
  const transf = useQuery({
    queryKey: ['conferencia-transf', base?.data, data, grupoIds.join(',')],
    queryFn: () => transferenciasNoPeriodo(grupoIds, base!.data, data),
    enabled: !!base && data > base.data && online,
  })

  const resultado =
    base && saldoInformado !== null && consumo.data !== undefined
      ? conferir({ saldoAnteriorCentavos: base.saldo_centavos, consumoCentavos: consumo.data, saldoInformadoCentavos: saldoInformado })
      : null

  async function salvar() {
    setErro(null)
    setAviso(null)
    if (!contaId) return setErro('Escolha a conta.')
    if (saldoInformado === null) return setErro('Informe o saldo do extrato.')
    if (base && data <= base.data) return setErro(`A data precisa ser depois da última conferência (${formatarData(base.data)}).`)
    setOcupado(true)
    try {
      await salvarConferencia(contaId, data, saldoInformado)
      setSaldoTexto('')
      setAviso('Conferência salva.')
      await qc.invalidateQueries({ queryKey: ['conferencia-ultima', contaId] })
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Conferência de saldo</h2>
        <Link to="/cadastros" className="btn-secundario px-3 py-1 text-sm">‹ Cadastros</Link>
      </div>
      <p className="text-sm text-slate-600">
        Informe o saldo do extrato da tag. O app compara com o saldo esperado (saldo anterior − pedágios e estacionamentos lançados) e mostra o que falta lançar.
      </p>

      {contas.length === 0 && <p className="text-slate-500">Cadastre uma conta em Formas de pagamento e contas.</p>}
      {contas.length > 0 && (
        <div>
          <label className="rotulo" htmlFor="conta-conf">Conta</label>
          <select id="conta-conf" className="campo" value={contaId ?? ''} onChange={(e) => setContaEscolhida(e.target.value)}>
            {contas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </div>
      )}

      {!online && <p className="text-sm text-slate-500">A conferência precisa de internet.</p>}
      {ultima.error && <p className="text-red-700">{mensagemErro(ultima.error)}</p>}

      {contaId && ultima.isSuccess && (
        <section className="cartao space-y-3">
          {base ? (
            <p className="text-sm">
              Última conferência: <strong>{formatarBRL(base.saldo_centavos)}</strong> em {formatarData(base.data)}.
            </p>
          ) : (
            <p className="text-sm text-slate-700">Primeira conferência desta conta: informe o saldo atual para começar.</p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="rotulo" htmlFor="data-conf">Data do extrato</label>
              <input id="data-conf" type="date" className="campo" value={data} onChange={(e) => setData(e.target.value)} />
            </div>
            <div>
              <label className="rotulo" htmlFor="saldo-conf">Saldo do extrato</label>
              <input id="saldo-conf" className="campo tabular-nums" inputMode="decimal" placeholder="0,00" value={saldoTexto} onChange={(e) => setSaldoTexto(e.target.value)} />
            </div>
          </div>

          {base && resultado && (
            <div className={`space-y-1 rounded-lg p-3 text-sm ${resultado.situacao === 'confere' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>
              <div className="font-semibold">
                {resultado.situacao === 'confere'
                  ? '✓ Confere com o que está lançado'
                  : resultado.situacao === 'entrou'
                    ? `Entrou ${formatarBRL(resultado.diferencaCentavos)} a mais do que está lançado`
                    : `Saiu ${formatarBRL(-resultado.diferencaCentavos)} a mais do que está lançado`}
              </div>
              <div>Saldo esperado: {formatarBRL(resultado.saldoEsperadoCentavos)} (anterior {formatarBRL(base.saldo_centavos)} − consumo lançado {formatarBRL(consumo.data ?? 0)})</div>
              <div>Transferências lançadas no período (ex.: recargas no cartão): {formatarBRL(transf.data ?? 0)}</div>
              {resultado.situacao === 'entrou' && <p className="text-xs">Provável recarga que ainda não foi lançada no cartão (grupo Transferências).</p>}
              {resultado.situacao === 'saiu' && <p className="text-xs">Provável pedágio ou estacionamento que ainda não foi lançado.</p>}
            </div>
          )}
          {base && data <= base.data && <p className="text-xs text-amber-700">A data precisa ser depois da última conferência.</p>}

          {erro && <p className="text-sm text-red-700">{erro}</p>}
          {aviso && <p className="text-sm text-emerald-700">{aviso}</p>}
          <button className="btn-primario w-full py-2" disabled={!online || ocupado || saldoInformado === null} onClick={salvar}>
            {base ? 'Salvar conferência' : 'Salvar saldo inicial'}
          </button>
          {saldoInformado !== null && <p className="text-xs text-slate-500">Saldo digitado: {centavosParaInput(saldoInformado)}</p>}
        </section>
      )}
    </div>
  )
}
