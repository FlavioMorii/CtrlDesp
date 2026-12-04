import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import DespesaForm from '../components/DespesaForm'
import { useConfirmacao } from '../components/Confirmar'
import { useCadastros } from '../lib/cadastros'
import { formVazio, type FormDespesa } from '../lib/despesa'
import { formatarBRL, parseBRL } from '../lib/dinheiro'
import { hojeISO, parseISO } from '../lib/parcelas'
import {
  definirAtivo, encerrarRecorrente, excluirRecorrente, formDeRecorrente, mesDe, modeloDeForm, salvarRecorrente,
  useRecorrentes, type Recorrente,
} from '../lib/recorrentes'
import { mensagemErro } from '../lib/supabase'
import { novoUUID } from '../lib/uuid'
import { useAlteracoesNaoSalvas, useEdicaoNaoSalva } from '../lib/alteracoes'

type Edicao = { rec: Recorrente | null; form: FormDespesa }

/** Cadastro de despesas recorrentes: assinaturas e contas que se repetem todo mês. */
export default function Recorrentes() {
  const cad = useCadastros()
  const q = useQueryClient()
  const { data, isLoading, error } = useRecorrentes()
  const { confirmar, dialogo } = useConfirmacao()
  const [edicao, setEdicao] = useState<Edicao | null>(null)
  const [nome, setNome] = useState('')
  const [tipo, setTipo] = useState<'fixo' | 'variavel'>('fixo')
  const [erro, setErro] = useState<string | null>(null)
  // Formulário aberto com algo alterado (nome, tipo ou o lançamento modelo) e não salvo.
  const [formAlterado, setFormAlterado] = useState(false)
  useEffect(() => setFormAlterado(false), [edicao])
  useEdicaoNaoSalva(edicao ? { nome, tipo } : null, edicao?.form.id)
  useAlteracoesNaoSalvas(!!edicao && formAlterado)
  const padrao = cad.perfil?.responsavel_padrao_id ?? null
  const hoje = hojeISO()
  // Totais das recorrentes ativas e vigentes: fixas (valor fixo do mês) e variáveis (referência).
  const vigentes = (data?.recorrentes ?? []).filter((r) => r.ativo && !(r.fim !== null && r.fim < mesDe(hoje)))
  const fixasVigentes = vigentes.filter((r) => r.tipo === 'fixo')
  const variaveisVigentes = vigentes.filter((r) => r.tipo === 'variavel')
  const totalFixo = fixasVigentes.reduce((s, r) => s + r.valor_centavos, 0)
  const totalVariaveis = variaveisVigentes.reduce((s, r) => s + r.valor_centavos, 0)
  // Ao editar, a tela rola até o formulário (ele fica no alto, e o botão ficava na lista).
  const formRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (edicao) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [edicao])
  // Ordem da lista: pelo dia do mês previsto ou pelo nome.
  const [ordem, setOrdem] = useState<'dia' | 'nome'>('dia')
  const lista = [...(data?.recorrentes ?? [])].sort((a, b) =>
    ordem === 'dia' ? a.dia_do_mes - b.dia_do_mes || a.nome.localeCompare(b.nome, 'pt-BR') : a.nome.localeCompare(b.nome, 'pt-BR'),
  )

  function novo() {
    setErro(null)
    setNome('')
    setTipo('fixo')
    setEdicao({ rec: null, form: { ...formVazio(novoUUID(), null, null, padrao), data: hoje } })
  }

  function editar(r: Recorrente) {
    setErro(null)
    setNome(r.nome)
    setTipo(r.tipo)
    setEdicao({ rec: r, form: formDeRecorrente(r, mesDe(hoje), r.valor_centavos, padrao) })
  }

  async function salvar(_payloads: unknown, form: FormDespesa) {
    const m = modeloDeForm(form)
    if (!m.ok) throw new Error(m.erro)
    if (!nome.trim()) throw new Error('Informe o nome da recorrência (ex.: Netflix, Energia).')
    const valor = parseBRL(form.valorTexto)
    if (valor === null || valor <= 0) throw new Error('Informe o valor (para variáveis, o valor deste mês serve de referência).')
    const dia = parseISO(form.data).d
    await salvarRecorrente(edicao?.rec?.id ?? null, {
      nome: nome.trim(),
      tipo,
      valor_centavos: valor,
      dia_do_mes: dia,
      inicio: edicao?.rec ? edicao.rec.inicio : mesDe(form.data),
      modelo: m.modelo,
    })
    setEdicao(null)
    await q.invalidateQueries({ queryKey: ['recorrentes'] })
  }

  async function acao(fn: () => Promise<void>) {
    setErro(null)
    try {
      await fn()
      await q.invalidateQueries({ queryKey: ['recorrentes'] })
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }

  const extras = (
    <div className="space-y-3 rounded-lg border border-marca-200 bg-marca-50/40 p-3">
      <div>
        <label className="rotulo" htmlFor="nome-rec">Nome da recorrência</label>
        <input id="nome-rec" className="campo" placeholder="Ex.: Netflix, Energia" value={nome} onChange={(e) => setNome(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">Tipo:</span>
        {(['fixo', 'variavel'] as const).map((t) => (
          <label key={t} className="flex items-center gap-1.5">
            <input type="radio" name="tipo-rec" checked={tipo === t} onChange={() => setTipo(t)} />
            {t === 'fixo' ? 'Valor fixo (ex.: assinatura)' : 'Valor variável (ex.: energia)'}
          </label>
        ))}
      </div>
      <p className="text-xs text-slate-600">
        Todo mês, esta despesa aparece na listagem para confirmar. Em valor variável, você ajusta o valor do mês antes de confirmar.
        Mudanças neste cadastro valem para os meses ainda não confirmados.
      </p>
    </div>
  )

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {dialogo}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Despesas recorrentes</h2>
      </div>
      {error && <p className="text-red-700">{mensagemErro(error)}</p>}
      {erro && <p className="text-sm text-red-700">{erro}</p>}

      {vigentes.length > 0 && (
        <div className="cartao space-y-1 text-sm">
          <div className="flex justify-between gap-2">
            <span className="text-slate-600">Fixas por mês ({fixasVigentes.length})</span>
            <span className="font-semibold tabular-nums">{formatarBRL(totalFixo)}</span>
          </div>
          {variaveisVigentes.length > 0 && (
            <div className="flex justify-between gap-2 text-xs text-slate-500">
              <span>Variáveis, pela referência ({variaveisVigentes.length})</span>
              <span className="tabular-nums">{formatarBRL(totalVariaveis)}</span>
            </div>
          )}
          <p className="text-xs text-slate-500">Considera só as recorrências ativas e não encerradas.</p>
        </div>
      )}

      {edicao ? (
        <section ref={formRef} className="cartao space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{edicao.rec ? 'Editar recorrência' : 'Nova recorrência'}</h3>
            <button className="btn-secundario px-3 py-1 text-sm" onClick={() => setEdicao(null)}>Cancelar</button>
          </div>
          <DespesaForm
            key={edicao.form.id}
            inicial={edicao.form}
            textoSalvar={edicao.rec ? 'Salvar alterações' : 'Salvar recorrência'}
            onSalvar={salvar}
            onAlterado={() => setFormAlterado(true)}
            extras={extras}
          />
        </section>
      ) : (
        <button className="btn-primario w-full py-2" disabled={!cad.perfil} onClick={novo}>+ Nova recorrência</button>
      )}

      {isLoading && <p className="text-slate-500">Carregando…</p>}
      {data && data.recorrentes.length === 0 && !edicao && (
        <p className="text-center text-sm text-slate-500">Nenhuma recorrência cadastrada.</p>
      )}
      {(data?.recorrentes.length ?? 0) > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-slate-600">Ordenar por:</span>
          <button type="button" onClick={() => setOrdem('dia')} className={`chip ${ordem === 'dia' ? 'chip-on' : 'chip-off'}`}>Dia de vencimento</button>
          <button type="button" onClick={() => setOrdem('nome')} className={`chip ${ordem === 'nome' ? 'chip-on' : 'chip-off'}`}>Nome</button>
        </div>
      )}
      {lista.map((r) => {
        const encerrada = r.fim !== null && r.fim < mesDe(hoje)
        const status = encerrada ? 'encerrada' : r.ativo ? 'ativa' : 'pausada'
        return (
          <div key={r.id} className={`cartao space-y-2 text-sm ${r.ativo && !encerrada ? '' : 'opacity-70'}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{r.nome}</div>
                <div className="text-xs text-slate-500">
                  {r.tipo === 'fixo' ? 'fixo' : 'variável'} · todo dia {r.dia_do_mes} · desde {parseISO(r.inicio).m}/{parseISO(r.inicio).a}
                </div>
              </div>
              <div className="text-right">
                <div className="font-semibold tabular-nums">{formatarBRL(r.valor_centavos)}</div>
                <span className="text-xs text-slate-500">{status}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-secundario py-1 text-sm" disabled={!cad.perfil || encerrada} onClick={() => editar(r)}>Editar</button>
              {!encerrada && (
                <button className="btn-secundario py-1 text-sm" onClick={() => acao(() => definirAtivo(r.id, !r.ativo))}>
                  {r.ativo ? 'Pausar' : 'Retomar'}
                </button>
              )}
              {!encerrada && (
                <button
                  className="btn-secundario py-1 text-sm"
                  onClick={async () => {
                    if (await confirmar(`Encerrar "${r.nome}"? Os meses já confirmados continuam; não aparecem meses novos.`, false)) {
                      await acao(() => encerrarRecorrente(r.id, mesDe(hoje)))
                    }
                  }}
                >
                  Encerrar
                </button>
              )}
              <button
                className="btn-perigo py-1 text-sm"
                onClick={async () => {
                  if (await confirmar(`Excluir "${r.nome}"? As despesas já confirmadas são mantidas.`)) await acao(() => excluirRecorrente(r.id))
                }}
              >
                Excluir
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

