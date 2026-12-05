import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import DespesaForm from '../components/DespesaForm'
import { useConfirmacao } from '../components/Confirmar'
import { useCadastros } from '../lib/cadastros'
import { buscarDespesa, despesaParaPayload } from '../lib/consultas'
import { payloadParaForm } from '../lib/despesa'
import { useOnline } from '../lib/online'
import { formatarBRL } from '../lib/dinheiro'
import { formatarData } from '../lib/parcelas'
import { mensagemErro, supabase } from '../lib/supabase'
import { buscarChavesVinculoDaDespesa, desfazerVinculosDaDespesa } from '../lib/conferenciaFatura'
import { enviarDespesa } from '../lib/sync'
import type { PayloadDespesa } from '../lib/tipos'
import { useAlteracoesNaoSalvas } from '../lib/alteracoes'

export default function EditarDespesa() {
  const { id } = useParams<{ id: string }>()
  const cad = useCadastros()
  const online = useOnline()
  const navigate = useNavigate()
  const location = useLocation()
  // Volta para a tela anterior do app; se a página foi aberta direto (link/recarga), vai para a lista.
  // Quem chama pode pedir outra volta (ex.: Conferência de fatura), que tem de receber a tela de novo depois de salvar.
  const retornar = (location.state as { retornar?: string } | null)?.retornar
  const voltar = () => {
    if (retornar) navigate(retornar)
    else if (location.key !== 'default') navigate(-1)
    else navigate('/despesas', { replace: true })
  }
  const qc = useQueryClient()
  const [erroExcluir, setErroExcluir] = useState<string | null>(null)
  // Algo foi alterado no formulário e ainda não foi salvo: o Voltar avisa antes de sair.
  const [sujo, setSujo] = useState(false)
  useAlteracoesNaoSalvas(sujo)
  const { confirmar, dialogo } = useConfirmacao()
  const q = useQuery({ queryKey: ['despesa', id], queryFn: () => buscarDespesa(id!), enabled: !!id, staleTime: 0 })
  // Compra paga em mais de uma forma (ex.: cartão + cashback): as partes são despesas separadas.
  const compraId = q.data?.despesa.compra_id ?? null
  // Vínculos de conferência e plano da compra: impedem dividir por grupo ou usar vale nesta despesa.
  const despesaId = q.data?.despesa.id ?? null
  const chavesVinculo = useQuery({
    queryKey: ['vinculos-despesa', despesaId],
    enabled: !!despesaId,
    queryFn: () => buscarChavesVinculoDaDespesa(despesaId!),
  })
  const chaveDaCompra = q.data ? (q.data.despesa.compra_id ?? q.data.despesa.id) : null
  const planoDaCompra = useQuery({
    queryKey: ['plano-compra', chaveDaCompra],
    enabled: !!chaveDaCompra,
    queryFn: async () => {
      const { data, error } = await supabase.from('planos_recebimento').select('id').eq('compra_id', chaveDaCompra!)
      if (error) throw error
      return data ?? []
    },
  })
  const [desfazendoVinculo, setDesfazendoVinculo] = useState(false)
  const [erroVinculo, setErroVinculo] = useState<string | null>(null)
  const partesCompra = useQuery({
    queryKey: ['compra-partes', compraId],
    enabled: !!compraId,
    queryFn: async () => {
      const { data, error } = await supabase.from('despesas').select('id, valor_centavos, forma_pagamento_id').eq('compra_id', compraId!)
      if (error) throw error
      return (data ?? []) as { id: string; valor_centavos: number; forma_pagamento_id: string }[]
    },
  })

  if (q.isLoading || !cad.perfil) return <p className="text-slate-500">Carregando…</p>
  if (q.error) return <p className="text-red-700">{mensagemErro(q.error)}</p>
  if (!q.data) return <p className="text-slate-500">Despesa não encontrada (talvez tenha sido excluída).</p>

  const d = q.data
  const inicial = payloadParaForm(despesaParaPayload(d), cad.perfil.responsavel_padrao_id)
  const lancadoPor = cad.perfis.find((p) => p.id === d.despesa.usuario_id)?.nome
  const aviso = d.recebidos > 0
    ? `Esta despesa tem ${d.recebidos} parte(s) de terceiros já marcada(s) como recebida(s). As marcações são mantidas quando a parcela e o responsável continuam os mesmos. Deseja continuar?`
    : null

  // Motivo que impede dividir ou usar vale: recebimentos, plano, compra já dividida ou vínculo de conferência.
  const partesN = partesCompra.data?.length ?? 1
  const vinculadas = chavesVinculo.data ?? []
  const motivoForte = d.recebidos > 0
    ? 'Esta despesa tem recebimentos de terceiros: não dá para dividir por grupo nem usar vale.'
    : (planoDaCompra.data ?? []).length > 0
      ? 'A compra tem plano de pagamento: não dá para dividir por grupo nem usar vale.'
      : partesN > 1
        ? 'Esta compra já está dividida em partes.'
        : null
  const bloqueioDivisao = motivoForte ?? (vinculadas.length > 0 ? 'A linha desta despesa está vinculada na conferência de fatura: desfaça o vínculo para dividir ou usar vale.' : null)

  async function desfazerVinculo() {
    setErroVinculo(null)
    setDesfazendoVinculo(true)
    try {
      await desfazerVinculosDaDespesa(vinculadas)
      await qc.invalidateQueries({ queryKey: ['vinculos-despesa'] })
    } catch (e) {
      setErroVinculo(mensagemErro(e))
    } finally {
      setDesfazendoVinculo(false)
    }
  }

  async function salvar(payloads: PayloadDespesa[]) {
    // A 1ª parte é a própria despesa; as demais (divisão por grupo ou vale) são novas.
    for (const payload of payloads) await enviarDespesa(payload)
    await qc.invalidateQueries()
    voltar()
  }

  async function excluir() {
    const msg = d.recebidos > 0 ? `${aviso}\n\nA despesa será EXCLUÍDA.` : 'Excluir esta despesa e todas as parcelas?'
    if (!(await confirmar(msg))) return
    setErroExcluir(null)
    const { error } = await supabase.rpc('excluir_despesa', { p_id: d.despesa.id, p_atualizado_em: d.despesa.atualizado_em })
    if (error) {
      setErroExcluir(mensagemErro(error))
      return
    }
    await qc.invalidateQueries()
    voltar()
  }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      {dialogo}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 className="text-lg font-semibold">Editar despesa</h2>
        <span className="text-xs text-slate-500">
          Lançada por {lancadoPor ?? '?'} em {formatarData(d.despesa.criado_em.slice(0, 10))}
        </span>
      </div>
      {partesCompra.data && partesCompra.data.length > 1 && (
        <div className="rounded-lg bg-marca-50 p-3 text-sm">
          <div className="font-medium">
            Compra paga em partes: total {formatarBRL(partesCompra.data.reduce((s, p) => s + Number(p.valor_centavos), 0))}
          </div>
          <ul className="mt-1 space-y-0.5 text-xs text-slate-700">
            {partesCompra.data.map((p) => (
              <li key={p.id}>
                {p.id === d.despesa.id ? 'Esta despesa' : cad.formas.find((f) => f.id === p.forma_pagamento_id)?.nome ?? 'Outra forma'}: {formatarBRL(Number(p.valor_centavos))}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-slate-500">Esta tela altera só esta parte. Para mudar o total, ajuste cada parte separadamente.</p>
        </div>
      )}

      {!motivoForte && vinculadas.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <div>Esta despesa está vinculada à conferência de fatura. Para dividir por grupo ou usar vale, desfaça o vínculo.</div>
          <button className="btn-secundario mt-2 py-1 text-sm" disabled={!online || desfazendoVinculo} onClick={desfazerVinculo}>
            {desfazendoVinculo ? 'Desfazendo…' : 'Desfazer vínculo'}
          </button>
          {erroVinculo && <p className="mt-1 text-xs text-red-700">{erroVinculo}</p>}
        </div>
      )}

      <DespesaForm
        key={d.despesa.atualizado_em}
        inicial={inicial}
        textoSalvar="Salvar alterações"
        onSalvar={salvar}
        podeDividirGrupos
        bloqueioDivisao={bloqueioDivisao}
        avisoAntesDeSalvar={aviso}
        onAlterado={() => setSujo(true)}
        desabilitado={online ? null : 'Edição e exclusão exigem conexão com a internet.'}
        rodape={
          <button type="button" className="btn-perigo py-3" onClick={excluir} disabled={!online}>
            Excluir
          </button>
        }
      />
      {erroExcluir && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{erroExcluir}</p>}
    </div>
  )
}
