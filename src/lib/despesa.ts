// Modelo do formulário de despesa e conversão para o payload de `salvar_despesa`.
import { centavosParaInput, formatarBRL, parseBRL, parsePercentual } from './dinheiro'
import { novoUUID } from './uuid'
import { analisarFatura, gerarParcelas, hojeISO, type AnaliseFatura, type CartaoConfig, type DataISO } from './parcelas'
import { calcularRateio, percentualEmCentavos, ratearParcelas, type EntradaDivisao, type Rateio } from './rateio'
import type { Conta, FormaPagamento, Grupo, PayloadDespesa } from './tipos'

export interface DivisaoForm {
  responsavelId: string
  modo: 'valor' | 'percentual'
  texto: string
}

export interface EscolhaFatura {
  /** null = usar a calculada. */
  mesFatura: DataISO | null
  /** True quando o usuário tocou numa opção. */
  confirmada: boolean
}

/**
 * Parte de uma compra dividida por grupo/subgrupo. Cada parte vira uma despesa própria,
 * com o seu valor, grupo, subgrupo e divisão; forma, conta, data, loja e parcelas são da compra.
 */
export interface ParteForm {
  id: string
  /** Valor digitado em reais ("valor") ou percentual do total ("percentual"). */
  modo: 'valor' | 'percentual'
  valorTexto: string
  descricao: string
  grupoId: string | null
  subgrupoId: string | null
  divisoes: DivisaoForm[]
}

/** Valor da parte em centavos, conforme o modo escolhido. Null se o texto for inválido. */
export function centavosDaParte(p: ParteForm, totalCentavos: number | null): number | null {
  if (p.modo === 'percentual') {
    const pct = parsePercentual(p.valorTexto)
    if (pct === null || !totalCentavos) return null
    return percentualEmCentavos(totalCentavos, pct)
  }
  return parseBRL(p.valorTexto)
}

/** Parte da compra paga com outra forma sem conta (ex.: vale-presente, cashback). */
export interface ValeForm {
  valorTexto: string
  formaId: string | null
}

export interface FormDespesa {
  id: string
  atualizadoEmEsperado: string | null
  data: DataISO
  valorTexto: string
  formaId: string | null
  contaId: string | null
  grupoId: string | null
  subgrupoId: string | null
  qtdParcelas: number
  loja: string
  descricao: string
  fatura: EscolhaFatura
  responsavelPadraoId: string | null
  divisoes: DivisaoForm[]
  /** Evento do lançamento (ex.: viagem). Opcional. */
  eventoId?: string | null
  /** Opcionais: só existem na tela de lançamento novo. */
  dividirGrupos?: boolean
  /** Valor pago com vale/cashback: a outra parte da compra vai para a forma escolhida. */
  vale?: ValeForm
  /** Compra à qual a despesa pertence (quando é parte de uma compra paga em mais de uma forma). */
  compraId?: string | null
  /** Só para grupos que não são gasto (ex.: recarga de tag): conta/tag que recebeu o valor. */
  contaDestinoId?: string | null
  partes?: ParteForm[]
}

/** Cadastros de que as regras do formulário precisam. */
export interface CtxFormas {
  formas: FormaPagamento[]
  contas: Conta[]
  /** Grupos, para saber se a despesa é transferência (aceita conta de destino). */
  grupos?: Grupo[]
}

export function formVazio(id: string, formaId: string | null, contaId: string | null, responsavelPadraoId: string | null): FormDespesa {
  return {
    id,
    atualizadoEmEsperado: null,
    data: hojeISO(),
    valorTexto: '',
    formaId,
    contaId,
    grupoId: null,
    subgrupoId: null,
    qtdParcelas: 1,
    loja: '',
    descricao: '',
    fatura: { mesFatura: null, confirmada: false },
    responsavelPadraoId,
    divisoes: [],
  }
}

export function formaDe(ctx: CtxFormas, formaId: string | null): FormaPagamento | undefined {
  return ctx.formas.find((f) => f.id === formaId)
}

export function ehCredito(ctx: CtxFormas, formaId: string | null): boolean {
  return formaDe(ctx, formaId)?.tipo === 'credito'
}

/** Contas filhas da forma (ativas, mais a conta já escolhida, se estiver inativa). */
export function contasParaForma(contas: Conta[], formaId: string | null, incluirId?: string | null): Conta[] {
  return contas.filter((c) => c.forma_pagamento_id === formaId && (c.ativa || c.id === incluirId))
}

export function cartaoConfig(conta: Conta | undefined | null): CartaoConfig | null {
  if (!conta || !conta.dia_fechamento || !conta.dia_vencimento) return null
  return { dia_fechamento: conta.dia_fechamento, dia_vencimento: conta.dia_vencimento, margem_alerta_dias: conta.margem_alerta_dias }
}

/** Análise da 1ª fatura para o formulário (null se não for crédito ou faltar dado). */
export function analiseDoForm(form: FormDespesa, ctx: CtxFormas): AnaliseFatura | null {
  if (!ehCredito(ctx, form.formaId) || !form.data) return null
  const cfg = cartaoConfig(ctx.contas.find((c) => c.id === form.contaId))
  if (!cfg) return null
  return analisarFatura(form.data, cfg)
}

/** Salvar fica bloqueado até a confirmação quando a compra está na margem de fechamento. */
export function precisaConfirmarFatura(form: FormDespesa, ctx: CtxFormas): boolean {
  const a = analiseDoForm(form, ctx)
  return !!a && a.naMargem && !form.fatura.confirmada
}

export function divisoesParaEntrada(divisoes: DivisaoForm[]): { ok: true; entradas: EntradaDivisao[] } | { ok: false; erro: string } {
  const entradas: EntradaDivisao[] = []
  for (const d of divisoes) {
    if (!d.responsavelId) return { ok: false, erro: 'Escolha o responsável de cada divisão.' }
    const quantia = d.modo === 'valor' ? parseBRL(d.texto) : parsePercentual(d.texto)
    if (quantia === null || quantia <= 0) return { ok: false, erro: 'Informe o valor ou percentual de cada divisão.' }
    entradas.push({ responsavelId: d.responsavelId, modo: d.modo, quantia })
  }
  return { ok: true, entradas }
}

export type ResultadoPayload = { ok: true; payload: PayloadDespesa } | { ok: false; erro: string }

/** Valida o formulário e monta o payload completo, com parcelas e rateios calculados no aparelho. */
export function montarPayload(form: FormDespesa, ctx: CtxFormas): ResultadoPayload {
  const valor = parseBRL(form.valorTexto)
  if (valor === null || valor <= 0) return { ok: false, erro: 'Informe um valor maior que zero.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.data)) return { ok: false, erro: 'Informe a data.' }
  const forma = formaDe(ctx, form.formaId)
  if (!forma) return { ok: false, erro: 'Escolha a forma de pagamento.' }
  const conta = form.contaId ? ctx.contas.find((c) => c.id === form.contaId) : undefined
  if (form.contaId && (!conta || conta.forma_pagamento_id !== forma.id)) return { ok: false, erro: 'A conta escolhida não pertence a esta forma de pagamento.' }
  if (forma.exige_conta && !conta) return { ok: false, erro: 'Escolha a conta.' }
  if (!form.grupoId) return { ok: false, erro: 'Escolha o grupo.' }
  if (!form.subgrupoId) return { ok: false, erro: 'Escolha o subgrupo.' }
  if (!form.responsavelPadraoId) return { ok: false, erro: 'Defina o responsável pela despesa.' }
  // Conta de destino só vale para transferências (grupo que não é gasto); em outros grupos é descartada.
  const grupo = ctx.grupos?.find((g) => g.id === form.grupoId)
  const destino = grupo?.conta_como_gasto === false && form.contaDestinoId ? ctx.contas.find((c) => c.id === form.contaDestinoId) : undefined
  if (grupo?.conta_como_gasto === false && form.contaDestinoId && (!destino || destino.id === conta?.id)) {
    return { ok: false, erro: 'Conta de destino inválida.' }
  }

  const credito = forma.tipo === 'credito'
  const qtd = credito ? form.qtdParcelas : 1
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 72) return { ok: false, erro: 'Número de parcelas inválido (1 a 72).' }
  if (qtd > valor) return { ok: false, erro: 'Valor pequeno demais para tantas parcelas.' }

  let primeiraFatura: DataISO | null = null
  let alterada = false
  const cfg = cartaoConfig(conta)
  if (credito) {
    if (!conta) return { ok: false, erro: 'Escolha o cartão.' }
    if (!cfg) return { ok: false, erro: 'O cartão não tem dia de fechamento e vencimento.' }
    const a = analisarFatura(form.data, cfg)
    if (a.naMargem && !form.fatura.confirmada) return { ok: false, erro: 'Confirme a fatura da 1ª parcela.' }
    primeiraFatura = form.fatura.mesFatura ?? a.calculada.mesFatura
    alterada = primeiraFatura !== a.calculada.mesFatura
  }

  const div = divisoesParaEntrada(form.divisoes)
  if (!div.ok) return div
  const rateio = calcularRateio(valor, form.responsavelPadraoId, div.entradas)
  if (!rateio.ok) return rateio

  const parcelas = gerarParcelas({ valorCentavos: valor, qtdParcelas: qtd, data: form.data, credito, primeiraFatura, cartao: cfg })
  const matriz = ratearParcelas(parcelas.map((p) => p.valor_centavos), rateio.rateios)

  return {
    ok: true,
    payload: {
      id: form.id,
      atualizado_em_esperado: form.atualizadoEmEsperado,
      data: form.data,
      valor_centavos: valor,
      forma_pagamento_id: forma.id,
      conta_id: conta?.id ?? null,
      grupo_id: form.grupoId,
      subgrupo_id: form.subgrupoId,
      loja: form.loja.trim() || null,
      descricao: form.descricao.trim() || null,
      qtd_parcelas: qtd,
      primeira_fatura: primeiraFatura,
      fatura_confirmada: credito && form.fatura.confirmada,
      fatura_alterada_manual: alterada,
      evento_id: form.eventoId ?? null,
      compra_id: form.compraId ?? null,
      conta_destino_id: destino?.id ?? null,
      rateios: rateio.rateios,
      parcelas: parcelas.map((p, i) => ({ ...p, rateios: matriz[i] })),
    },
  }
}

export type ResultadoPayloads = { ok: true; payloads: PayloadDespesa[] } | { ok: false; erro: string }

/**
 * Um lançamento, ou vários quando a compra é dividida por grupo/subgrupo (uma despesa por parte).
 * As partes têm de somar exatamente o valor total da compra.
 */
/** Compra paga em parte com vale: duas despesas ligadas por compra_id (a do cartão leva o total menos o vale). */
function montarComVale(form: FormDespesa, ctx: CtxFormas, vale: ValeForm): ResultadoPayloads {
  const total = parseBRL(form.valorTexto)
  if (total === null || total <= 0) return { ok: false, erro: 'Informe o valor total da compra.' }
  const valorVale = parseBRL(vale.valorTexto)
  if (valorVale === null || valorVale <= 0) return { ok: false, erro: 'Informe o valor pago com vale.' }
  if (valorVale >= total) return { ok: false, erro: 'O valor pago com vale precisa ser menor que o total da compra.' }
  if (!vale.formaId) return { ok: false, erro: 'Escolha a forma do vale.' }
  // Compra: a da despesa (se já for parte de uma compra) ou a própria despesa.
  const compraId = form.compraId ?? form.id
  const cartao = montarPayload({ ...form, vale: undefined, compraId, valorTexto: centavosParaInput(total - valorVale) }, ctx)
  if (!cartao.ok) return { ok: false, erro: `Parte no pagamento principal: ${cartao.erro}` }
  const outra = montarPayload(
    {
      ...form,
      vale: undefined,
      id: novoUUID(),
      // Parte nova: não tem controle de conflito da despesa original.
      atualizadoEmEsperado: null,
      compraId,
      formaId: vale.formaId,
      contaId: null,
      contaDestinoId: null,
      qtdParcelas: 1,
      fatura: { mesFatura: null, confirmada: false },
      valorTexto: centavosParaInput(valorVale),
      divisoes: [],
    },
    ctx,
  )
  if (!outra.ok) return { ok: false, erro: `Parte paga com vale: ${outra.erro}` }
  // A parte do vale segue a divisão da parte do cartão, na mesma proporção (ex.: se o cartão é 100% de um terceiro, o vale também).
  const rateiosVale = ratearPelaMesmaDivisao(valorVale, cartao.payload.rateios)
  const valePayload: PayloadDespesa = {
    ...outra.payload,
    rateios: rateiosVale,
    parcelas: outra.payload.parcelas.map((p) => ({ ...p, rateios: rateiosVale })),
  }
  return { ok: true, payloads: [cartao.payload, valePayload] }
}

/**
 * Divide um valor na mesma proporção de uma divisão já feita (maior resto para completar os centavos).
 * Quem fica com zero sai da lista.
 */
export function ratearPelaMesmaDivisao(valor: number, base: Rateio[]): Rateio[] {
  const total = base.reduce((s, r) => s + r.valor_centavos, 0)
  if (total <= 0) return base.length ? [{ responsavel_id: base[0].responsavel_id, valor_centavos: valor }] : []
  const partes = base.map((r) => ({ responsavel_id: r.responsavel_id, cota: Math.floor((valor * r.valor_centavos) / total), resto: (valor * r.valor_centavos) % total }))
  const faltam = valor - partes.reduce((s, p) => s + p.cota, 0)
  const ordem = [...partes].sort((a, b) => b.resto - a.resto)
  for (let i = 0; i < faltam; i++) ordem[i % ordem.length].cota += 1
  return partes.filter((p) => p.cota > 0).map((p) => ({ responsavel_id: p.responsavel_id, valor_centavos: p.cota }))
}

export function montarPayloads(form: FormDespesa, ctx: CtxFormas): ResultadoPayloads {
  if (form.vale) {
    if (form.dividirGrupos) return { ok: false, erro: 'Não dá para dividir por grupo e pagar com vale na mesma compra.' }
    return montarComVale(form, ctx, form.vale)
  }
  if (!form.dividirGrupos) {
    const r = montarPayload(form, ctx)
    return r.ok ? { ok: true, payloads: [r.payload] } : r
  }
  const partes = form.partes ?? []
  if (partes.length < 2) return { ok: false, erro: 'Divida a compra em pelo menos duas partes.' }
  const total = parseBRL(form.valorTexto)
  if (total === null || total <= 0) return { ok: false, erro: 'Informe o valor total da compra.' }

  const valores: number[] = []
  let soma = 0
  for (const [i, p] of partes.entries()) {
    const valor = centavosDaParte(p, total)
    if (valor === null || valor <= 0) return { ok: false, erro: `Informe o valor da parte ${i + 1}.` }
    valores.push(valor)
    soma += valor
  }
  if (soma !== total) {
    return { ok: false, erro: `As partes somam ${formatarBRL(soma)}, mas o total da compra é ${formatarBRL(total)}.` }
  }

  const payloads: PayloadDespesa[] = []
  for (const [i, p] of partes.entries()) {
    const r = montarPayload(
      {
        ...form,
        dividirGrupos: false,
        partes: undefined,
        id: p.id,
        // Só a 1ª parte é a despesa original (com controle de conflito); as demais são novas.
        atualizadoEmEsperado: i === 0 ? form.atualizadoEmEsperado : null,
        valorTexto: centavosParaInput(valores[i]),
        descricao: p.descricao,
        grupoId: p.grupoId,
        subgrupoId: p.subgrupoId,
        divisoes: p.divisoes,
      },
      ctx,
    )
    if (!r.ok) return { ok: false, erro: `Parte ${i + 1}: ${r.erro}` }
    payloads.push(r.payload)
  }
  return { ok: true, payloads }
}

/**
 * Converte um payload (da fila ou montado a partir do servidor) de volta para o formulário.
 * O responsável "do restante" é o padrão do usuário, se ele estiver no rateio; senão, o último.
 */
export function payloadParaForm(p: PayloadDespesa, responsavelPadraoUsuario: string | null): FormDespesa {
  const ids = p.rateios.map((r) => r.responsavel_id)
  const padrao = responsavelPadraoUsuario && ids.includes(responsavelPadraoUsuario)
    ? responsavelPadraoUsuario
    : (ids[ids.length - 1] ?? responsavelPadraoUsuario)
  const centavosTexto = (c: number) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`
  return {
    id: p.id,
    atualizadoEmEsperado: p.atualizado_em_esperado,
    data: p.data,
    valorTexto: centavosTexto(p.valor_centavos),
    formaId: p.forma_pagamento_id ?? null,
    contaId: p.conta_id,
    grupoId: p.grupo_id,
    subgrupoId: p.subgrupo_id,
    qtdParcelas: p.qtd_parcelas,
    loja: p.loja ?? '',
    descricao: p.descricao ?? '',
    eventoId: p.evento_id ?? null,
    compraId: p.compra_id ?? null,
    contaDestinoId: p.conta_destino_id ?? null,
    fatura: { mesFatura: p.primeira_fatura, confirmada: p.primeira_fatura !== null },
    responsavelPadraoId: padrao,
    divisoes: p.rateios
      .filter((r) => r.responsavel_id !== padrao)
      .map((r) => ({ responsavelId: r.responsavel_id, modo: 'valor' as const, texto: centavosTexto(r.valor_centavos) })),
  }
}
