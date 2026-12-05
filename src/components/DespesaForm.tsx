import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import { formatarBRL, parseBRL } from '../lib/dinheiro'
import {
  analiseDoForm,
  cartaoConfig,
  contasParaForma,
  formaDe,
  montarPayloads,
  precisaConfirmarFatura,
  type DivisaoForm,
  type FormDespesa,
  type ParteForm,
} from '../lib/despesa'
import { definirExibirSiglas, exibirSiglas, ultimaConta } from '../lib/prefs'
import { mensagemErro, supabase } from '../lib/supabase'
import { hojeISO } from '../lib/parcelas'
import { novoUUID } from '../lib/uuid'
import { rotulo, type PayloadDespesa } from '../lib/tipos'
import DividirDespesa from './DividirDespesa'
import PartesGrupo from './PartesGrupo'
import { useConfirmacao } from './Confirmar'
import PrimeiraParcela from './PrimeiraParcela'
import CampoValor from './CampoValor'

interface Props {
  inicial: FormDespesa
  textoSalvar: string
  /** Recebe um payload por despesa: uma só, ou várias quando a compra é dividida por grupo. */
  onSalvar: (payloads: PayloadDespesa[], form: FormDespesa) => Promise<void>
  /** Se informado, pede confirmação antes de salvar (ex.: partes já recebidas). */
  avisoAntesDeSalvar?: string | null
  desabilitado?: string | null
  autoFoco?: boolean
  rodape?: React.ReactNode
  /** Guarda o lançamento como pendente, sem validar (para completar depois). */
  onGuardarPendente?: (form: FormDespesa) => void
  /** Chamado na primeira alteração feita pelo usuário. */
  onAlterado?: () => void
  /** Permite dividir a compra por grupo/subgrupo (só em lançamento novo). */
  podeDividirGrupos?: boolean
  /** Motivo que impede dividir ou usar vale nesta despesa (ex.: já tem recebimentos). Mostrado no lugar das opções. */
  bloqueioDivisao?: string | null
  /** Ação ao lado do motivo (ex.: desfazer um vínculo de conferência). */
  bloqueioAcao?: ReactNode
  /** Campos extras exibidos antes do botão de salvar (ex.: dados de uma recorrência). */
  extras?: React.ReactNode
}

export default function DespesaForm({ inicial, textoSalvar, onSalvar, avisoAntesDeSalvar, desabilitado, autoFoco, rodape, onAlterado, podeDividirGrupos, bloqueioDivisao, bloqueioAcao, extras, onGuardarPendente }: Props) {
  const cad = useCadastros()
  const [f, setF] = useState<FormDespesa>(inicial)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [siglas, setSiglas] = useState(exibirSiglas)
  const { confirmar, dialogo } = useConfirmacao()
  // Criação rápida de evento, sem sair do lançamento.
  const [criandoEvento, setCriandoEvento] = useState<string | null>(null)
  const [erroEvento, setErroEvento] = useState<string | null>(null)
  const [eventoAberto, setEventoAberto] = useState(false)
  const alternarSiglas = (v: boolean) => {
    setSiglas(v)
    definirExibirSiglas(v)
  }
  const valorRef = useRef<HTMLInputElement>(null)

  const set = (parcial: Partial<FormDespesa>) => {
    setErro(null)
    setF((x) => ({ ...x, ...parcial }))
    onAlterado?.()
  }
  const hoje = hojeISO()
  const dataNaoEHoje = f.data !== hoje
  const semFatura = { fatura: { mesFatura: null, confirmada: false } }

  const ctx = cad
  const formas = cad.formas.filter((x) => x.ativo || x.id === inicial.formaId)
  // Formas usadas para a parte paga com vale: à vista e sem conta (ex.: Vale-presente / cashback).
  const formasVale = cad.formas.filter((x) => x.ativo && x.tipo === 'avista' && !x.exige_conta)
  const forma = formaDe(ctx, f.formaId)
  const credito = forma?.tipo === 'credito'
  const exigeConta = forma?.exige_conta ?? true
  const contas = contasParaForma(cad.contas, f.formaId, inicial.contaId)
  const grupos = cad.grupos.filter((g) => g.ativo || g.id === inicial.grupoId)
  const subgrupos = cad.subgrupos.filter((s) => s.grupo_id === f.grupoId && (s.ativo || s.id === inicial.subgrupoId))
  const usadoNasDivisoes = (id: string) => f.divisoes.some((d) => d.responsavelId === id) || (f.partes ?? []).some((p) => p.divisoes.some((d) => d.responsavelId === id))
  const responsaveis = cad.responsaveis.filter((r) => r.ativo || r.id === f.responsavelPadraoId || usadoNasDivisoes(r.id))
  const conta = cad.contas.find((c) => c.id === f.contaId)
  // A chave Nomes/Siglas só aparece se algum item tiver sigla cadastrada.
  const temSiglas = [...cad.formas, ...cad.contas, ...cad.grupos].some((x) => x.sigla)
  const usarSigla = siglas && temSiglas
  const dica = (x: { nome: string; sigla?: string | null }) => (usarSigla && x.sigla ? x.nome : undefined)
  const cfg = cartaoConfig(conta)
  const analise = useMemo(() => analiseDoForm(f, ctx), [f, ctx])
  const valorCentavos = parseBRL(f.valorTexto)
  const bloqueadoFatura = precisaConfirmarFatura(f, ctx)

  function trocarForma(formaId: string) {
    const nova = formaDe(ctx, formaId)
    const compat = contasParaForma(cad.contas, formaId, inicial.contaId)
    let contaId: string | null = null
    if (compat.some((c) => c.id === f.contaId)) contaId = f.contaId
    else {
      const ultima = ultimaConta(formaId)
      if (ultima && compat.some((c) => c.id === ultima)) contaId = ultima
      else if (compat.length === 1 && nova?.exige_conta) contaId = compat[0].id
    }
    set({ formaId, contaId, qtdParcelas: nova?.tipo === 'credito' ? f.qtdParcelas : 1, ...semFatura })
  }

  function trocarGrupo(grupoId: string) {
    const subs = cad.subgrupos.filter((s) => s.grupo_id === grupoId && s.ativo)
    set({ grupoId, subgrupoId: subs.length === 1 ? subs[0].id : null })
  }

  // Liga/desliga a divisão por grupo. Ao ligar, a 1ª parte herda o grupo e a divisão atuais.
  function alternarDividirGrupos() {
    if (f.dividirGrupos) {
      set({ dividirGrupos: false, partes: [] })
      return
    }
    // Na edição, a 1ª parte é a própria despesa (mantém o controle de conflito).
    const primeira: ParteForm = { id: inicial.atualizadoEmEsperado ? inicial.id : novoUUID(), modo: 'valor', valorTexto: '', descricao: f.descricao, grupoId: f.grupoId, subgrupoId: f.subgrupoId, divisoes: f.divisoes }
    const segunda: ParteForm = { id: novoUUID(), modo: 'valor', valorTexto: '', descricao: '', grupoId: null, subgrupoId: null, divisoes: [] }
    set({ dividirGrupos: true, partes: [primeira, segunda], vale: undefined })
  }

  // Parte paga com vale/cashback: abre o campo do valor e da forma, ou tira.
  function alternarVale() {
    if (f.vale) return set({ vale: undefined })
    set({ vale: { valorTexto: '', formaId: formasVale[0]?.id ?? null } })
  }

  // Trocar o responsável padrão vale para a compra inteira; tira dos rateios quem virou o padrão.
  function trocarPadrao(id: string) {
    set({
      responsavelPadraoId: id,
      divisoes: f.divisoes.filter((d) => d.responsavelId !== id),
      partes: f.partes?.map((p) => ({ ...p, divisoes: p.divisoes.filter((d: DivisaoForm) => d.responsavelId !== id) })),
    })
  }

  async function criarEvento() {
    const nome = (criandoEvento ?? '').trim()
    if (!nome) return setErroEvento('Digite o nome do evento.')
    setErroEvento(null)
    try {
      const { data, error } = await supabase.from('eventos').insert({ nome }).select('id').single()
      if (error) throw error
      await atualizarCadastros()
      set({ eventoId: data.id })
      setCriandoEvento(null)
    } catch (e) {
      setErroEvento(mensagemErro(e))
    }
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const r = montarPayloads(f, ctx)
    if (!r.ok) {
      setErro(r.erro)
      return
    }
    if (avisoAntesDeSalvar && !(await confirmar(avisoAntesDeSalvar))) return
    setSalvando(true)
    try {
      await onSalvar(r.payloads, f)
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setSalvando(false)
    }
  }

  if (!cad.perfil) return <p className="text-slate-500">Carregando cadastros…</p>

  return (
    <form onSubmit={enviar} className="space-y-4">
      {dialogo}
      <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-2">
        <div>
          <label className="rotulo" htmlFor="valor">Valor</label>
          <div className="flex items-center rounded-lg border border-slate-300 bg-white px-3 focus-within:border-marca-600 focus-within:ring-2 focus-within:ring-marca-600/20">
            <span className="text-slate-500">R$</span>
            <CampoValor
              id="valor"
              ref={valorRef}
              autoFocus={autoFoco}
              enterKeyHint="next"
              placeholder="0,00"
              className="min-w-0 w-full bg-transparent px-2 py-2 text-xl font-semibold outline-none"
              value={f.valorTexto}
              onValor={(valorTexto) => set({ valorTexto })}
            />
          </div>
        </div>
        <div>
          <label className={`rotulo ${dataNaoEHoje ? 'text-amber-700' : ''}`} htmlFor="data">Data{dataNaoEHoje ? ' (não é hoje)' : ''}</label>
          <input
            id="data"
            type="date"
            required
            className={`campo min-w-0 px-2 py-2 text-sm ${dataNaoEHoje ? 'border-amber-400 bg-amber-50' : ''}`}
            value={f.data}
            onChange={(e) => set({ data: e.target.value, ...semFatura })}
          />
          {dataNaoEHoje && (
            <button type="button" className="mt-1 text-xs font-medium text-marca-700 underline" onClick={() => set({ data: hoje, ...semFatura })}>
              Usar hoje
            </button>
          )}
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="rotulo mb-0">Forma de pagamento</span>
          {temSiglas && (
            <div className="flex overflow-hidden rounded-lg border border-slate-300 text-xs" role="group" aria-label="Exibir botões por">
              {([false, true] as const).map((v) => (
                <button key={String(v)} type="button" aria-pressed={siglas === v} onClick={() => alternarSiglas(v)} className={`px-2 py-1 ${siglas === v ? 'bg-marca-700 text-white' : 'bg-white text-slate-600'}`}>
                  {v ? 'Siglas' : 'Nomes'}
                </button>
              ))}
            </div>
          )}
        </div>
        {formas.length === 0 ? (
          <p className="text-sm text-amber-700">Nenhuma forma de pagamento cadastrada. Cadastre em Cadastros › Formas de pagamento e contas.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {formas.map((x) => (
              <button key={x.id} type="button" title={dica(x)} aria-label={x.nome} onClick={() => trocarForma(x.id)} className={`chip ${f.formaId === x.id ? 'chip-on' : 'chip-off'}`}>
                {rotulo(x, usarSigla)}
                {!x.ativo && ' (inativa)'}
              </button>
            ))}
          </div>
        )}
      </div>

      {forma && (exigeConta || contas.length > 0) && (
      <div>
        <span className="rotulo">{credito ? 'Cartão' : 'Conta'}{exigeConta ? '' : ' (opcional)'}</span>
        {contas.length === 0 ? (
          <p className="text-sm text-amber-700">Nenhuma conta cadastrada em "{forma.nome}". Cadastre em Cadastros › Formas de pagamento e contas.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {contas.map((c) => (
              <button key={c.id} type="button" title={dica(c)} aria-label={c.nome} onClick={() => set({ contaId: f.contaId === c.id && !exigeConta ? null : c.id, ...semFatura })} className={`chip ${f.contaId === c.id ? 'chip-on' : 'chip-off'}`}>
                {rotulo(c, usarSigla)}
                {!c.ativa && ' (inativa)'}
              </button>
            ))}
          </div>
        )}
      </div>
      )}

      {credito && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <label className="rotulo mb-0" htmlFor="parcelas">Parcelas</label>
            <button type="button" className="btn-secundario px-3 py-1" onClick={() => set({ qtdParcelas: Math.max(1, f.qtdParcelas - 1) })}>−</button>
            <input id="parcelas" inputMode="numeric" className="campo w-16 text-center" value={f.qtdParcelas} onChange={(e) => set({ qtdParcelas: Math.max(1, Math.min(72, Number(e.target.value.replace(/\D/g, '')) || 1)) })} />
            <button type="button" className="btn-secundario px-3 py-1" onClick={() => set({ qtdParcelas: Math.min(72, f.qtdParcelas + 1) })}>+</button>
          </div>
          {analise && cfg ? (
            <PrimeiraParcela analise={analise} cartao={cfg} escolha={f.fatura} onEscolha={(fatura) => set({ fatura })} qtdParcelas={f.qtdParcelas} valorCentavos={valorCentavos} />
          ) : conta ? (
            <p className="text-sm text-amber-700">Este cartão não tem dia de fechamento/vencimento.</p>
          ) : null}
        </div>
      )}

      {/* A loja é a mesma para todo o lançamento, por isso fica antes dos grupos. */}
      <div>
        <label className="rotulo" htmlFor="loja">Loja (opcional)</label>
        <input id="loja" list="lojas" className="campo" autoComplete="off" value={f.loja} onChange={(e) => set({ loja: e.target.value })} />
        <datalist id="lojas">
          {cad.lojas.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      </div>

      {/* Evento: recolhido numa linha; abre só quando a pessoa quer escolher ou criar. */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-600">Evento:</span>
        <span className="font-medium">{cad.eventos.find((e) => e.id === f.eventoId)?.nome ?? 'nenhum'}</span>
        <button type="button" className="text-xs text-marca-700 underline" onClick={() => { setEventoAberto((v) => !v); setCriandoEvento(null) }}>
          {eventoAberto ? 'fechar' : 'alterar'}
        </button>
      </div>
      {eventoAberto && (
        <div className="-mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => { set({ eventoId: null }); setEventoAberto(false) }} className={`chip ${!f.eventoId ? 'chip-on' : 'chip-off'}`}>Sem evento</button>
          {cad.eventos.filter((e) => e.ativo || e.id === f.eventoId).map((e) => (
            <button key={e.id} type="button" onClick={() => { set({ eventoId: e.id }); setEventoAberto(false) }} className={`chip ${f.eventoId === e.id ? 'chip-on' : 'chip-off'}`}>{e.nome}</button>
          ))}
          {criandoEvento === null && (
            <button type="button" onClick={() => { setCriandoEvento(''); setErroEvento(null) }} className="chip chip-off">+ Novo evento</button>
          )}
          {criandoEvento !== null && (
            <div className="flex w-full flex-wrap items-center gap-2">
              <input
                className="campo min-w-0 flex-1 py-1"
                autoFocus
                placeholder="Ex.: Viagem Floripa"
                aria-label="Nome do novo evento"
                value={criandoEvento}
                onChange={(e) => setCriandoEvento(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void criarEvento() } }}
              />
              <button type="button" className="btn-primario py-1 text-sm" onClick={() => void criarEvento()}>Criar e usar</button>
              <button type="button" className="btn-secundario py-1 text-sm" onClick={() => setCriandoEvento(null)}>Cancelar</button>
              {erroEvento && <p className="w-full text-xs text-red-700">{erroEvento}</p>}
            </div>
          )}
        </div>
      )}

      {podeDividirGrupos && bloqueioDivisao && !f.dividirGrupos && !f.vale && (
        <div className="-mt-2 flex flex-wrap items-center justify-end gap-2 text-right text-xs text-slate-600">
          <span>{bloqueioDivisao}</span>
          {bloqueioAcao}
        </div>
      )}

      {podeDividirGrupos && !bloqueioDivisao && (
        <div className="-mt-2 flex flex-wrap justify-end gap-x-4 gap-y-1 text-right">
          {!f.dividirGrupos && (
            <button type="button" className="text-sm text-marca-700 underline" onClick={alternarVale}>
              {f.vale ? 'Não pagar com vale' : 'Parte paga com vale/cashback'}
            </button>
          )}
          <button type="button" className="text-sm text-marca-700 underline" onClick={alternarDividirGrupos}>
            {f.dividirGrupos ? 'Não dividir por grupo' : 'Dividir por grupo/subgrupo'}
          </button>
        </div>
      )}

      {f.vale && (
        <div className="space-y-2 rounded-lg bg-marca-50 p-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="rotulo" htmlFor="vale-valor">Pago com vale/cashback</label>
              <CampoValor
                id="vale-valor"
                className="campo"
                placeholder="0,00"
                value={f.vale.valorTexto}
                onValor={(valorTexto) => set({ vale: { ...f.vale!, valorTexto } })}
              />
            </div>
            <div>
              <span className="rotulo">No cartão (ou outra forma)</span>
              <div className="campo bg-white tabular-nums text-slate-700">
                {valorCentavos !== null && parseBRL(f.vale.valorTexto) !== null
                  ? formatarBRL(valorCentavos - (parseBRL(f.vale.valorTexto) ?? 0))
                  : '—'}
              </div>
            </div>
          </div>
          <div>
            <span className="rotulo">Forma do vale</span>
            {formasVale.length === 0 ? (
              <p className="text-xs text-amber-700">Cadastre uma forma à vista sem conta (ex.: Vale-presente / cashback) em Formas de pagamento.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {formasVale.map((x) => (
                  <button key={x.id} type="button" onClick={() => set({ vale: { ...f.vale!, formaId: x.id } })} className={`chip ${f.vale?.formaId === x.id ? 'chip-on' : 'chip-off'}`}>
                    {x.nome}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {f.dividirGrupos ? (
        <PartesGrupo
          totalCentavos={valorCentavos}
          partes={f.partes ?? []}
          onChange={(partes) => set({ partes })}
          grupos={cad.grupos.filter((g) => g.ativo)}
          subgrupos={cad.subgrupos}
          responsaveis={responsaveis}
          padraoId={f.responsavelPadraoId}
          onPadrao={trocarPadrao}
        />
      ) : (
      <>
      <div>
        <span className="rotulo">Grupo</span>
        <div className="flex flex-wrap gap-2">
          {grupos.map((g) => (
            <button key={g.id} type="button" title={dica(g)} aria-label={g.nome} onClick={() => trocarGrupo(g.id)} className={`chip ${f.grupoId === g.id ? 'chip-on' : 'chip-off'}`}>
              {rotulo(g, usarSigla)}
            </button>
          ))}
        </div>
      </div>

      {f.grupoId && (
        <div>
          <span className="rotulo">Subgrupo</span>
          <div className="flex flex-wrap gap-2">
            {subgrupos.map((s) => (
              <button key={s.id} type="button" onClick={() => set({ subgrupoId: s.id })} className={`chip ${f.subgrupoId === s.id ? 'chip-on' : 'chip-off'}`}>
                {s.nome}
              </button>
            ))}
          </div>
        </div>
      )}
      </>
      )}

      {/* Recarga de tag lançada no cartão: diz em qual conta/tag o valor entrou (usado na conferência de saldo). */}
      {f.grupoId && cad.grupos.find((g) => g.id === f.grupoId)?.conta_como_gasto === false && (
        <div>
          <span className="rotulo">Conta/tag que recebeu (opcional)</span>
          <div className="flex flex-wrap gap-2">
            {cad.contas.filter((c) => (c.ativa || c.id === inicial.contaDestinoId) && c.id !== f.contaId).map((c) => (
              <button key={c.id} type="button" title={cad.formas.find((x) => x.id === c.forma_pagamento_id)?.nome} onClick={() => set({ contaDestinoId: f.contaDestinoId === c.id ? null : c.id })} className={`chip ${f.contaDestinoId === c.id ? 'chip-on' : 'chip-off'}`}>
                {c.nome}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">Para recarga de tag: o valor entra no saldo esperado da tag na conferência de saldo.</p>
        </div>
      )}

      {/* Com a divisão por grupo, a descrição é de cada parte (ver PartesGrupo). */}
      {!f.dividirGrupos && (
        <div>
          <label className="rotulo" htmlFor="descricao">Descrição (opcional)</label>
          <input id="descricao" className="campo" value={f.descricao} onChange={(e) => set({ descricao: e.target.value })} />
        </div>
      )}

      {!f.dividirGrupos && (
        <DividirDespesa
          totalCentavos={valorCentavos}
          responsaveis={responsaveis}
          padraoId={f.responsavelPadraoId}
          onPadrao={trocarPadrao}
          divisoes={f.divisoes}
          onChange={(divisoes) => set({ divisoes })}
        />
      )}

      {erro && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{erro}</p>}
      {desabilitado && <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">{desabilitado}</p>}

      {extras}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primario flex-1 py-3 text-lg" disabled={salvando || bloqueadoFatura || !!desabilitado}>
          {salvando ? 'Salvando…' : textoSalvar}
        </button>
        {onGuardarPendente && (
          <button type="button" className="btn-secundario py-3" disabled={salvando} onClick={() => onGuardarPendente(f)}>
            Guardar pendente
          </button>
        )}
        {rodape}
      </div>
      {bloqueadoFatura && <p className="text-center text-sm text-orange-700">Escolha a fatura da 1ª parcela para habilitar o Salvar.</p>}
    </form>
  )
}
