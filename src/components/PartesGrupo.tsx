import { centavosDaParte, type ParteForm } from '../lib/despesa'
import { centavosParaInput, formatarBRL } from '../lib/dinheiro'
import { novoUUID } from '../lib/uuid'
import type { Grupo, Responsavel, Subgrupo } from '../lib/tipos'
import DividirDespesa from './DividirDespesa'
import CampoValor from './CampoValor'

interface Props {
  totalCentavos: number | null
  partes: ParteForm[]
  onChange: (partes: ParteForm[]) => void
  grupos: Grupo[]
  subgrupos: Subgrupo[]
  responsaveis: Responsavel[]
  padraoId: string | null
  onPadrao: (id: string) => void
}

/** Percentual com 2 casas, no formato brasileiro ("33,33"). */
const textoPct = (centavos: number, total: number) => ((centavos * 100) / total).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')

/** Lançamento dividido por grupo/subgrupo: cada parte tem valor (R$ ou %), grupo, subgrupo, descrição e divisão próprios. */
export default function PartesGrupo({ totalCentavos, partes, onChange, grupos, subgrupos, responsaveis, padraoId, onPadrao }: Props) {
  const total = totalCentavos ?? 0
  // Valor de cada parte em centavos (null = ainda não preenchida ou inválida).
  const valores = partes.map((p) => centavosDaParte(p, totalCentavos) ?? 0)
  const restante = total - valores.reduce((s, v) => s + v, 0)
  // Saldo para uma parte = total menos o que as outras já ocupam.
  const saldoPara = (i: number) => total - valores.reduce((s, v, j) => (j === i ? s : s + v), 0)

  const atualizar = (i: number, parcial: Partial<ParteForm>) => onChange(partes.map((p, j) => (j === i ? { ...p, ...parcial } : p)))

  function trocarModo(i: number, modo: ParteForm['modo']) {
    if (partes[i].modo === modo) return
    // Converte o valor já digitado para o novo modo, sem perder a informação.
    const v = valores[i]
    const texto = total > 0 && v > 0 ? (modo === 'percentual' ? textoPct(v, total) : centavosParaInput(v)) : ''
    atualizar(i, { modo, valorTexto: texto })
  }

  // Ao entrar numa parte vazia, traz o saldo que falta para o total.
  function preencherSaldo(i: number) {
    const saldo = saldoPara(i)
    if (partes[i].valorTexto === '' && saldo > 0) atualizar(i, { modo: 'valor', valorTexto: centavosParaInput(saldo) })
  }

  function escolherGrupo(i: number, grupoId: string) {
    const subs = subgrupos.filter((s) => s.grupo_id === grupoId && s.ativo)
    atualizar(i, { grupoId, subgrupoId: subs.length === 1 ? subs[0].id : null })
  }

  function adicionar() {
    const nova: ParteForm = { id: novoUUID(), modo: 'valor', valorTexto: '', descricao: '', grupoId: null, subgrupoId: null, divisoes: [] }
    onChange([...partes, nova])
  }

  return (
    <div className="space-y-3 rounded-lg border border-marca-200 bg-marca-50/40 p-3">
      <p className="text-sm text-slate-700">
        Divida a compra entre grupos. Cada parte vira uma despesa separada, com o seu valor, grupo, subgrupo, descrição e divisão.
      </p>

      {partes.map((p, i) => {
        const subs = subgrupos.filter((s) => s.grupo_id === p.grupoId && (s.ativo || s.id === p.subgrupoId))
        const saldo = saldoPara(i)
        const valorDaParte = valores[i]
        return (
          <div key={p.id} className="space-y-2 rounded-lg bg-white p-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Parte {i + 1}</span>
              {partes.length > 2 && (
                <button type="button" className="text-sm text-red-600 underline" onClick={() => onChange(partes.filter((_, j) => j !== i))}>
                  Remover
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex overflow-hidden rounded-lg border border-slate-300 text-sm">
                {(['valor', 'percentual'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => trocarModo(i, m)} className={`px-2 py-2 ${p.modo === m ? 'bg-marca-700 text-white' : 'bg-white'}`}>
                    {m === 'valor' ? 'R$' : '%'}
                  </button>
                ))}
              </div>
              {p.modo === 'valor' ? (
                <CampoValor
                  aria-label={`Valor da parte ${i + 1}`}
                  placeholder={centavosParaInput(Math.max(saldo, 0)) || '0,00'}
                  className="campo min-w-0 flex-1 text-lg font-semibold"
                  value={p.valorTexto}
                  onFocus={() => preencherSaldo(i)}
                  onValor={(valorTexto) => atualizar(i, { valorTexto })}
                />
              ) : (
                <input
                  aria-label={`Valor da parte ${i + 1}`}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  className="campo min-w-0 flex-1 text-lg font-semibold"
                  value={p.valorTexto}
                  onFocus={() => preencherSaldo(i)}
                  onChange={(e) => atualizar(i, { valorTexto: e.target.value })}
                />
              )}
            </div>
            <div className="text-xs text-slate-500">
              {p.modo === 'percentual'
                ? valorDaParte > 0 && `= ${formatarBRL(valorDaParte)}`
                : total > 0 && valorDaParte > 0 && `= ${textoPct(valorDaParte, total)}% do total`}
              {total > 0 && <span className={valorDaParte > 0 ? 'ml-2' : ''}>· saldo para esta parte: {formatarBRL(Math.max(saldo, 0))}</span>}
            </div>

            <div className="flex flex-wrap gap-2">
              {grupos.map((g) => (
                <button key={g.id} type="button" onClick={() => escolherGrupo(i, g.id)} className={`chip ${p.grupoId === g.id ? 'chip-on' : 'chip-off'}`}>
                  {g.nome}
                </button>
              ))}
            </div>
            {p.grupoId && (
              <div className="flex flex-wrap gap-2">
                {subs.map((s) => (
                  <button key={s.id} type="button" onClick={() => atualizar(i, { subgrupoId: s.id })} className={`chip ${p.subgrupoId === s.id ? 'chip-on' : 'chip-off'}`}>
                    {s.nome}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="rotulo" htmlFor={`descricao-${p.id}`}>Descrição desta parte (opcional)</label>
              <input id={`descricao-${p.id}`} className="campo" value={p.descricao} onChange={(e) => atualizar(i, { descricao: e.target.value })} />
            </div>

            <DividirDespesa
              totalCentavos={valorDaParte > 0 ? valorDaParte : null}
              responsaveis={responsaveis}
              padraoId={padraoId}
              onPadrao={onPadrao}
              divisoes={p.divisoes}
              onChange={(divisoes) => atualizar(i, { divisoes })}
            />
          </div>
        )
      })}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" className="btn-secundario py-1" onClick={adicionar}>
          + Adicionar parte
        </button>
        <span className={restante === 0 ? 'text-emerald-700' : 'text-amber-700'}>
          {restante === 0
            ? '✓ As partes conferem com o total'
            : restante > 0
              ? `Faltam ${formatarBRL(restante)} (${total > 0 ? textoPct(restante, total) : '0'}%)`
              : `Passou ${formatarBRL(-restante)} do total`}
        </span>
      </div>
    </div>
  )
}
