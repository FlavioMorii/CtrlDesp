import { useState } from 'react'
import { useCadastros } from '../lib/cadastros'
import { buscarLancamentosApp, compararFatura, type ResultadoFatura } from '../lib/conferenciaFatura'
import { decodificarArquivo, lerFaturaCsv, type FaturaCsv } from '../lib/faturaCsv'
import { formatarBRL } from '../lib/dinheiro'
import { formatarData, formatarDiaMes, rotuloMesLongo } from '../lib/parcelas'
import { useOnline } from '../lib/online'
import { mensagemErro } from '../lib/supabase'

/** Confere a fatura do cartão com o CSV exportado pelo banco. */
export default function ConferenciaFatura() {
  const cad = useCadastros()
  const online = useOnline()
  const [fatura, setFatura] = useState<FaturaCsv | null>(null)
  const [resultado, setResultado] = useState<ResultadoFatura | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  const cartoesCadastrados = cad.contas.filter((c) => c.ultimos_digitos)
  const finaisCadastrados = new Set(cartoesCadastrados.map((c) => c.ultimos_digitos as string))

  async function escolherArquivo(arquivo: File | undefined) {
    setErro(null)
    setResultado(null)
    setFatura(null)
    if (!arquivo) return
    try {
      const texto = decodificarArquivo(await arquivo.arrayBuffer())
      const f = lerFaturaCsv(texto)
      if (!f.mesFatura) throw new Error('Não encontrei o mês da fatura no arquivo ("Fatura Aberta - Mês/Ano").')
      if (f.lancamentos.length === 0) throw new Error('Não encontrei a lista de lançamentos no arquivo.')
      setFatura(f)
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  async function comparar() {
    if (!fatura?.mesFatura) return
    setErro(null)
    setOcupado(true)
    try {
      const finais = new Set([...fatura.cartoes.map((c) => c.final), ...fatura.lancamentos.map((l) => l.final)])
      const contas = cartoesCadastrados.filter((c) => finais.has(c.ultimos_digitos as string)).map((c) => ({ id: c.id, final: c.ultimos_digitos as string }))
      const lancApp = await buscarLancamentosApp(fatura.mesFatura, contas)
      setResultado(compararFatura(fatura, lancApp, finaisCadastrados))
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const somaConfere = fatura && fatura.subtotalCentavos !== null
    ? fatura.lancamentos.reduce((s, l) => s + l.valorCentavos, 0) === fatura.subtotalCentavos
    : null

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h2 className="text-lg font-semibold">Conferência de fatura com o CSV</h2>
      <p className="text-sm text-slate-600">
        Escolha o arquivo CSV da fatura (aberta ou fechada) exportado do banco. O app compara cada lançamento com as parcelas da fatura,
        pelo final do cartão e pelo valor. O cartão precisa ter os 4 últimos dígitos cadastrados.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        className="campo py-1 text-sm"
        onChange={(e) => escolherArquivo(e.target.files?.[0])}
      />
      {!online && <p className="text-sm text-slate-500">Sem conexão: a comparação precisa de internet.</p>}
      {erro && <p className="text-red-700">{erro}</p>}

      {fatura && (
        <section className="cartao space-y-2 text-sm">
          <p>
            <span className="font-semibold">{rotuloMesLongo(fatura.mesFatura!)}</span> · {fatura.lancamentos.length} lançamentos
            {fatura.subtotalCentavos !== null && (
              <> · subtotal do banco {formatarBRL(fatura.subtotalCentavos)}{somaConfere === false ? ' (não bate com a soma das linhas)' : ''}</>
            )}
          </p>
          <ul className="space-y-0.5 text-slate-600">
            {fatura.cartoes.map((c) => (
              <li key={c.final}>
                Final {c.final}{c.valorCentavos !== null ? ` · ${formatarBRL(c.valorCentavos)}` : ''}{c.vencimento ? ` · vence ${formatarData(c.vencimento)}` : ''}
              </li>
            ))}
          </ul>
          <button className="btn-primario" disabled={ocupado || !online} onClick={comparar}>
            {ocupado ? 'Comparando…' : 'Comparar com o app'}
          </button>
        </section>
      )}

      {resultado && (
        <div className="space-y-3">
          <p className="rounded-lg bg-slate-50 p-3 text-sm">
            <span className="font-semibold">{resultado.conferidos}</span> conferem ·{' '}
            <span className="font-semibold text-amber-700">{resultado.naoLancados.length}</span> no extrato e não lançados ·{' '}
            <span className="font-semibold text-red-700">{resultado.naoNoExtrato.length}</span> lançados e não no extrato
            <span className="mt-1 block text-xs text-slate-500">
              Soma do extrato {formatarBRL(resultado.somaExtratoCentavos)} · soma das parcelas no app {formatarBRL(resultado.somaAppCentavos)}
            </span>
          </p>

          {resultado.finaisSemCadastro.length > 0 && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Cartões sem final cadastrado: {resultado.finaisSemCadastro.join(', ')}. Cadastre-os em Formas de pagamento (campo dígitos) para conferir.
            </p>
          )}

          {resultado.naoLancados.length > 0 && (
            <div className="cartao space-y-1">
              <h3 className="font-semibold">No extrato e não lançados no app</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {resultado.naoLancados.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">
                      {formatarDiaMes(l.data)} · {l.descricao} {l.parcela ? `(${l.parcela.numero}/${l.parcela.total})` : ''} · final {l.final}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatarBRL(l.valorCentavos)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {resultado.naoNoExtrato.length > 0 && (
            <div className="cartao space-y-1">
              <h3 className="font-semibold">Lançados no app e não no extrato</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {resultado.naoNoExtrato.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2 py-1.5">
                    <span className="min-w-0 truncate">
                      {formatarDiaMes(a.data)} · {a.loja ?? 'sem loja'} {a.total > 1 ? `(${a.numero}/${a.total})` : ''} · final {a.final}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatarBRL(a.valorCentavos)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
