// Alterações não salvas: as telas de edição avisam aqui quando têm algo digitado e não salvo.
// O botão Voltar do topo e a barra de navegação perguntam antes de sair e perder as alterações.
import { createContext, useContext, useEffect, useId, useMemo, useRef, type ReactNode } from 'react'

interface Registro {
  registrar: (id: string, sujo: boolean) => void
  temAlteracao: () => boolean
  limpar: () => void
}

const Ctx = createContext<Registro>({ registrar: () => {}, temAlteracao: () => false, limpar: () => {} })

export function ProvedorAlteracoes({ children }: { children: ReactNode }) {
  const sujos = useRef(new Set<string>())
  const valor = useMemo<Registro>(
    () => ({
      registrar: (id, sujo) => {
        if (sujo) sujos.current.add(id)
        else sujos.current.delete(id)
      },
      temAlteracao: () => sujos.current.size > 0,
      limpar: () => sujos.current.clear(),
    }),
    [],
  )

  // Fechar ou recarregar a página também avisa (o navegador mostra a própria pergunta).
  useEffect(() => {
    const aoSair = (e: BeforeUnloadEvent) => {
      if (sujos.current.size === 0) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', aoSair)
    return () => window.removeEventListener('beforeunload', aoSair)
  }, [])

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export function useRegistroAlteracoes(): Registro {
  return useContext(Ctx)
}

/** Informa se a tela tem alterações não salvas. Ao sair da tela, o aviso some. */
export function useAlteracoesNaoSalvas(sujo: boolean) {
  const id = useId()
  const { registrar } = useContext(Ctx)
  useEffect(() => {
    registrar(id, sujo)
  }, [id, sujo, registrar])
  useEffect(() => () => registrar(id, false), [id, registrar])
}

/**
 * Para formulários abertos para criar ou editar um item: compara o que está na tela com o que havia
 * quando o formulário abriu. `valor` null = formulário fechado. `chave` identifica o item em edição.
 */
export function useEdicaoNaoSalva(valor: unknown, chave?: string | null) {
  const base = useRef<{ chave: string | null | undefined; json: string } | null>(null)
  const json = valor == null ? null : JSON.stringify(valor)
  if (json === null) base.current = null
  else if (base.current === null || base.current.chave !== chave) base.current = { chave, json }
  useAlteracoesNaoSalvas(json !== null && json !== base.current?.json)
}

/** Texto do aviso antes de sair com alterações não salvas. */
export const AVISO_ALTERACOES = 'Há alterações não salvas nesta tela. Se sair agora, elas serão perdidas. Sair mesmo assim?'
