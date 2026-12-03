import { useState, type FormEvent } from 'react'
import CampoNomeSigla from '../components/CampoNomeSigla'
import ExcluirCadastro, { AvisoUsoCadastros, useUsoCadastros } from '../components/ExcluirCadastro'
import { atualizarCadastros, useCadastros } from '../lib/cadastros'
import { useOnline } from '../lib/online'
import { mensagemErro, supabase } from '../lib/supabase'
import { contaDoFinal, lerFinaisExtras } from '../lib/cartoes'
import { normalizarSigla, TIPOS_FORMA, type Conta, type FormaPagamento, type TipoForma } from '../lib/tipos'
import { useEdicaoNaoSalva } from '../lib/alteracoes'

interface EdForma {
  id: string | null
  nome: string
  sigla: string
  tipo: TipoForma
  exige_conta: boolean
  ativo: boolean
}

interface EdConta {
  id: string | null
  formaId: string
  nome: string
  sigla: string
  dia_fechamento: string
  dia_vencimento: string
  margem_alerta_dias: string
  ativa: boolean
  titularId: string
  digitos: string
  /** Outros finais do mesmo cartão, separados por vírgula. */
  extras: string
}

/** Cadastro de formas de pagamento, cada uma com suas contas (cadastro filho). */
export default function FormasPagamento() {
  const cad = useCadastros()
  const online = useOnline()
  const [aberta, setAberta] = useState<string | null>(null)
  const [edForma, setEdForma] = useState<EdForma | null>(null)
  const [edConta, setEdConta] = useState<EdConta | null>(null)
  useEdicaoNaoSalva(edForma, edForma?.id ?? 'nova')
  useEdicaoNaoSalva(edConta, edConta?.id ?? `nova:${edConta?.formaId}`)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const { uso, carregado, erro: erroUso } = useUsoCadastros()

  async function executar(acao: () => PromiseLike<{ error: unknown }>[] | PromiseLike<{ error: unknown }>): Promise<boolean> {
    setErro(null)
    setOcupado(true)
    try {
      const r = acao()
      const resultados = await Promise.all(Array.isArray(r) ? r : [r])
      const falha = resultados.find((x) => x.error)
      if (falha) {
        setErro(mensagemErro(falha.error))
        return false
      }
      await atualizarCadastros()
      return true
    } catch (e) {
      setErro(mensagemErro(e))
      return false
    } finally {
      setOcupado(false)
    }
  }

  // ---------------- Formas ----------------
  function novaForma() {
    setEdConta(null)
    setErro(null)
    setEdForma({ id: null, nome: '', sigla: '', tipo: 'avista', exige_conta: true, ativo: true })
  }

  function editarForma(f: FormaPagamento) {
    setEdConta(null)
    setErro(null)
    setEdForma({ id: f.id, nome: f.nome, sigla: f.sigla ?? '', tipo: f.tipo, exige_conta: f.exige_conta, ativo: f.ativo })
  }

  async function salvarForma(e: FormEvent) {
    e.preventDefault()
    if (!edForma) return
    if (!edForma.nome.trim()) return setErro('Informe o nome.')
    const dados = { nome: edForma.nome.trim(), sigla: normalizarSigla(edForma.sigla), tipo: edForma.tipo, exige_conta: edForma.exige_conta, ativo: edForma.ativo }
    const ordem = Math.max(0, ...cad.formas.map((f) => f.ordem)) + 1
    const ok = await executar(() =>
      edForma.id
        ? supabase.from('formas_pagamento').update(dados).eq('id', edForma.id)
        : supabase.from('formas_pagamento').insert({ ...dados, ordem }),
    )
    if (ok) setEdForma(null)
  }

  function mover(f: FormaPagamento, delta: -1 | 1) {
    const lista = cad.formas
    const i = lista.findIndex((x) => x.id === f.id)
    const outra = lista[i + delta]
    if (!outra) return
    // Renumera tudo para evitar empates de `ordem` e troca as duas de lugar.
    const nova = [...lista]
    nova[i] = outra
    nova[i + delta] = f
    void executar(() =>
      nova
        .map((x, j) => ({ x, ordem: j + 1 }))
        .filter(({ x, ordem }) => x.ordem !== ordem)
        .map(({ x, ordem }) => supabase.from('formas_pagamento').update({ ordem }).eq('id', x.id)),
    )
  }

  // ---------------- Contas ----------------
  function novaConta(formaId: string) {
    setEdForma(null)
    setErro(null)
    setEdConta({ id: null, formaId, nome: '', sigla: '', dia_fechamento: '', dia_vencimento: '', margem_alerta_dias: '3', ativa: true, titularId: '', digitos: '', extras: '' })
  }

  function editarConta(c: Conta) {
    setEdForma(null)
    setErro(null)
    setEdConta({
      id: c.id, formaId: c.forma_pagamento_id, nome: c.nome, sigla: c.sigla ?? '', ativa: c.ativa,
      dia_fechamento: c.dia_fechamento?.toString() ?? '', dia_vencimento: c.dia_vencimento?.toString() ?? '',
      margem_alerta_dias: String(c.margem_alerta_dias), titularId: c.titular_id ?? '', digitos: c.ultimos_digitos ?? '',
      extras: (c.finais_extras ?? []).join(', '),
    })
  }

  async function salvarConta(e: FormEvent) {
    e.preventDefault()
    if (!edConta) return
    const forma = cad.formas.find((f) => f.id === edConta.formaId)
    const credito = forma?.tipo === 'credito'
    const dia = (t: string) => {
      const n = Number(t)
      return t.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 31 ? n : null
    }
    if (!edConta.nome.trim()) return setErro('Informe o nome.')
    // Cartão adicional recebe as datas do titular no banco, então não precisa informá-las.
    const adicional = credito && !!edConta.titularId
    if (credito && !adicional && (!dia(edConta.dia_fechamento) || !dia(edConta.dia_vencimento))) return setErro('Informe os dias de fechamento e vencimento (1 a 31).')
    const margem = Number(edConta.margem_alerta_dias)
    if (credito && !adicional && !(Number.isInteger(margem) && margem >= 0 && margem <= 15)) return setErro('Margem de alerta deve ser de 0 a 15 dias.')
    const digitos = edConta.digitos.trim()
    if (digitos && !/^\d{4}$/.test(digitos)) return setErro('Os últimos dígitos do cartão devem ter exatamente 4 números.')
    const extras = lerFinaisExtras(edConta.extras)
    if (credito && extras === null) return setErro('Cada um dos outros finais deve ter exatamente 4 números (separe com vírgula).')
    const outroDono = credito
      ? (extras ?? []).map((f) => ({ f, c: contaDoFinal(cad.contas.filter((x) => x.id !== edConta.id), f) })).find((x) => x.c)
      : undefined
    if (outroDono) return setErro(`O final ${outroDono.f} já é do cartão ${outroDono.c!.nome}.`)
    const dados = {
      ultimos_digitos: credito && digitos ? digitos : null,
      finais_extras: credito ? (extras ?? []).filter((f) => f !== digitos) : [],
      nome: edConta.nome.trim(),
      sigla: normalizarSigla(edConta.sigla),
      forma_pagamento_id: edConta.formaId,
      dia_fechamento: credito && !adicional ? dia(edConta.dia_fechamento) : null,
      dia_vencimento: credito && !adicional ? dia(edConta.dia_vencimento) : null,
      margem_alerta_dias: credito && !adicional ? margem : 3,
      ativa: edConta.ativa,
      titular_id: credito && edConta.titularId ? edConta.titularId : null,
    }
    const ok = await executar(() =>
      edConta.id ? supabase.from('contas').update(dados).eq('id', edConta.id) : supabase.from('contas').insert(dados),
    )
    if (ok) setEdConta(null)
  }

  // ---------------- Render ----------------
  const formForma = (ed: EdForma) => {
    const temContas = !!ed.id && cad.contas.some((c) => c.forma_pagamento_id === ed.id)
    const setF = (p: Partial<EdForma>) => setEdForma({ ...ed, ...p })
    return (
      <form onSubmit={salvarForma} className="space-y-3">
        <CampoNomeSigla
          rotuloNome="Nome da forma"
          nome={ed.nome}
          sigla={ed.sigla}
          placeholderNome="Ex.: Pix, Vale-refeição"
          placeholderSigla="PIX"
          onNome={(nome) => setF({ nome })}
          onSigla={(sigla) => setF({ sigla })}
          autoFoco
        />
        <div>
          <span className="rotulo">Comportamento</span>
          <div className="space-y-2">
            {TIPOS_FORMA.map((t) => (
              <label key={t.valor} className={`flex items-start gap-2 rounded-lg border p-2 text-sm ${ed.tipo === t.valor ? 'border-marca-700 bg-marca-50' : 'border-slate-200'} ${temContas ? 'opacity-60' : ''}`}>
                <input type="radio" className="mt-1" checked={ed.tipo === t.valor} disabled={temContas} onChange={() => setF({ tipo: t.valor, exige_conta: t.valor === 'credito' ? true : ed.exige_conta })} />
                <span>
                  <span className="block font-medium">{t.rotulo}</span>
                  <span className="text-slate-500">{t.descricao}</span>
                </span>
              </label>
            ))}
          </div>
          {temContas && <p className="mt-1 text-xs text-slate-500">O comportamento não pode mudar porque a forma já tem contas.</p>}
        </div>
        {ed.tipo === 'avista' && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={ed.exige_conta} onChange={(e) => setF({ exige_conta: e.target.checked })} /> Conta obrigatória no lançamento
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={ed.ativo} onChange={(e) => setF({ ativo: e.target.checked })} /> Ativa
        </label>
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        <div className="flex gap-2">
          <button className="btn-primario flex-1" disabled={ocupado}>Salvar</button>
          <button type="button" className="btn-secundario" onClick={() => setEdForma(null)}>Cancelar</button>
        </div>
        {ed.id && (
          <div className="border-t border-slate-100 pt-3">
            <ExcluirCadastro
              tipo="forma"
              id={ed.id}
              nome={ed.nome}
              usos={uso('forma', ed.id) + cad.contas.filter((c) => c.forma_pagamento_id === ed.id).reduce((s, c) => s + uso('conta', c.id), 0)}
              carregado={carregado}
              detalhe={temContas ? 'As contas desta forma também serão excluídas.' : undefined}
              onExcluido={() => { setEdForma(null); setAberta(null) }}
            />
          </div>
        )}
      </form>
    )
  }

  const formConta = (ed: EdConta, forma: FormaPagamento) => {
    const credito = forma.tipo === 'credito'
    const setC = (p: Partial<EdConta>) => setEdConta({ ...ed, ...p })
    // Titulares disponíveis: cartões da mesma forma que não são adicionais e não são este próprio cartão.
    const titulares = cad.contas.filter((c) => c.forma_pagamento_id === forma.id && !c.titular_id && c.id !== ed.id && c.ativa)
    const adicional = credito && !!ed.titularId
    return (
      <form onSubmit={salvarConta} className="space-y-3 rounded-lg border border-marca-200 bg-marca-50/40 p-3">
        <CampoNomeSigla
          rotuloNome={credito ? 'Nome do cartão' : 'Nome da conta'}
          nome={ed.nome}
          sigla={ed.sigla}
          placeholderNome={credito ? 'Ex.: Cartão Master' : 'Ex.: Banco BB'}
          placeholderSigla={credito ? 'MC' : 'BB'}
          onNome={(nome) => setC({ nome })}
          onSigla={(sigla) => setC({ sigla })}
          autoFoco
        />
        {credito && (
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="rotulo">Fechamento</label>
              <input className="campo" inputMode="numeric" disabled={adicional} value={ed.dia_fechamento} onChange={(e) => setC({ dia_fechamento: e.target.value })} placeholder="dia" />
            </div>
            <div>
              <label className="rotulo">Vencimento</label>
              <input className="campo" inputMode="numeric" disabled={adicional} value={ed.dia_vencimento} onChange={(e) => setC({ dia_vencimento: e.target.value })} placeholder="dia" />
            </div>
            <div>
              <label className="rotulo">Alerta (dias)</label>
              <input className="campo" inputMode="numeric" disabled={adicional} value={ed.margem_alerta_dias} onChange={(e) => setC({ margem_alerta_dias: e.target.value })} />
            </div>
          </div>
        )}
        {credito && (
          <div>
            <label className="rotulo" htmlFor="digitos">Últimos 4 dígitos do cartão (opcional)</label>
            <input id="digitos" className="campo" inputMode="numeric" maxLength={4} placeholder="1234" value={ed.digitos} onChange={(e) => setC({ digitos: e.target.value.replace(/\D/g, '') })} />
            <p className="mt-1 text-xs text-slate-500">Ajuda a reconhecer o cartão nas mensagens do banco.</p>
          </div>
        )}
        {credito && (
          <div>
            <label className="rotulo" htmlFor="extras">Outros finais deste cartão (opcional)</label>
            <input id="extras" className="campo" inputMode="numeric" placeholder="ex.: 5678, 9012" value={ed.extras} onChange={(e) => setC({ extras: e.target.value.replace(/[^\d,; ]/g, '') })} />
            <p className="mt-1 text-xs text-slate-500">
              Cartão reemitido com outro número ou cartão virtual: a conferência de fatura e as mensagens tratam esses finais como sendo deste cartão.
            </p>
          </div>
        )}
        {credito && (
          <div>
            <label className="rotulo" htmlFor="titular">Cartão titular</label>
            <select id="titular" className="campo" value={ed.titularId} onChange={(e) => setC({ titularId: e.target.value })}>
              <option value="">Nenhum (é um titular)</option>
              {titulares.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </select>
            <p className="mt-1 text-xs text-slate-500">Cartão adicional usa o fechamento, o vencimento e o alerta do titular, e a fatura é a dele.</p>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={ed.ativa} onChange={(e) => setC({ ativa: e.target.checked })} /> Ativa
        </label>
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        <div className="flex gap-2">
          <button className="btn-primario flex-1" disabled={ocupado}>Salvar</button>
          <button type="button" className="btn-secundario" onClick={() => setEdConta(null)}>Cancelar</button>
        </div>
        {ed.id && (
          <div className="border-t border-marca-100 pt-3">
            <ExcluirCadastro tipo="conta" id={ed.id} nome={ed.nome} usos={uso('conta', ed.id)} carregado={carregado} onExcluido={() => setEdConta(null)} />
          </div>
        )}
      </form>
    )
  }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Formas de pagamento e contas</h2>
        <button className="btn-primario py-1" disabled={!online} onClick={novaForma}>+ Forma</button>
      </div>
      <p className="text-sm text-slate-500">
        Cada forma de pagamento tem as suas contas. Formas do tipo <strong>Crédito</strong> têm cartões com fechamento e vencimento e permitem parcelar.
      </p>
      {!online && <p className="text-sm text-slate-500">Alterar cadastros exige conexão.</p>}
      <AvisoUsoCadastros erro={erroUso} />
      {!edForma && !edConta && erro && <p className="text-sm text-red-700">{erro}</p>}

      {edForma && !edForma.id && <div className="cartao">{formForma(edForma)}</div>}

      {cad.formas.map((f, i) => {
        const contas = cad.contas.filter((c) => c.forma_pagamento_id === f.id)
        const expandida = aberta === f.id
        const credito = f.tipo === 'credito'
        return (
          <div key={f.id} className={`cartao p-0 ${f.ativo ? '' : 'opacity-60'}`}>
            <button className="flex w-full items-center justify-between gap-2 px-3 py-3 text-left" onClick={() => setAberta(expandida ? null : f.id)}>
              <span className="min-w-0">
                <span className="font-medium">{f.nome}</span>
                {f.sigla && <span className="ml-1.5 rounded bg-marca-100 px-1.5 py-0.5 text-xs font-semibold text-marca-800">{f.sigla}</span>}
                {!f.ativo && <span className="ml-1 text-sm">(inativa)</span>}
                <span className="mt-0.5 flex flex-wrap gap-1 text-xs">
                  <span className={`rounded-full px-2 py-0.5 ${credito ? 'bg-violet-100 text-violet-800' : 'bg-slate-100 text-slate-700'}`}>{credito ? 'Crédito' : 'À vista'}</span>
                  {!f.exige_conta && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">conta opcional</span>}
                </span>
              </span>
              <span className="shrink-0 text-sm text-slate-500">
                {contas.filter((c) => c.ativa).length} {credito ? 'cartão(ões)' : 'conta(s)'} {expandida ? '▲' : '▼'}
              </span>
            </button>

            {expandida && (
              <div className="space-y-3 border-t border-slate-100 p-3">
                {edForma?.id === f.id ? (
                  formForma(edForma)
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button className="btn-secundario py-1 text-sm" disabled={!online} onClick={() => editarForma(f)}>Editar forma</button>
                    <button className="btn-secundario px-3 py-1 text-sm" disabled={!online || ocupado || i === 0} onClick={() => mover(f, -1)} aria-label="Subir">↑</button>
                    <button className="btn-secundario px-3 py-1 text-sm" disabled={!online || ocupado || i === cad.formas.length - 1} onClick={() => mover(f, 1)} aria-label="Descer">↓</button>
                    <button className="btn-primario py-1 text-sm" disabled={!online} onClick={() => novaConta(f.id)}>+ {credito ? 'Cartão' : 'Conta'}</button>
                  </div>
                )}

                {edConta && !edConta.id && edConta.formaId === f.id && formConta(edConta, f)}

                <ul className="divide-y divide-slate-100">
                  {contas.map((c) =>
                    edConta?.id === c.id ? (
                      <li key={c.id} className="py-2">{formConta(edConta, f)}</li>
                    ) : (
                      <li key={c.id}>
                        <button disabled={!online} onClick={() => editarConta(c)} className={`flex w-full items-center justify-between py-2 text-left text-sm hover:bg-slate-50 ${c.ativa ? '' : 'opacity-50'}`}>
                          <span>
                            <span className="block font-medium">
                              {c.nome}
                              {c.sigla && <span className="ml-1.5 rounded bg-marca-100 px-1.5 py-0.5 text-xs font-semibold text-marca-800">{c.sigla}</span>}
                              {!c.ativa && ' (inativa)'}
                            </span>
                            {credito && c.titular_id && (
                              <span className="block text-xs text-violet-700">adicional de {cad.contas.find((x) => x.id === c.titular_id)?.nome ?? '?'}</span>
                            )}
                            {credito && !c.titular_id && cad.contas.some((x) => x.titular_id === c.id) && (
                              <span className="block text-xs text-violet-700">titular de {cad.contas.filter((x) => x.titular_id === c.id).length} adicional(is)</span>
                            )}
                            {credito && (
                              <span className="text-xs text-slate-500">
                                fecha dia {c.dia_fechamento}, vence dia {c.dia_vencimento} · alerta {c.margem_alerta_dias} dias
                              </span>
                            )}
                          </span>
                          <span className="text-slate-400">›</span>
                        </button>
                      </li>
                    ),
                  )}
                  {contas.length === 0 && <li className="py-2 text-sm text-slate-500">{credito ? 'Nenhum cartão cadastrado.' : 'Nenhuma conta cadastrada.'}</li>}
                </ul>
              </div>
            )}
          </div>
        )
      })}
      {cad.formas.length === 0 && <p className="text-center text-slate-500">Nenhuma forma de pagamento cadastrada.</p>}
    </div>
  )
}
