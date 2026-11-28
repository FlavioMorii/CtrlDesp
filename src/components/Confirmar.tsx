import { useCallback, useEffect, useState, type ReactNode } from 'react'

interface Pendente {
  mensagem: string
  perigo: boolean
  resolver: (ok: boolean) => void
}

/**
 * Confirmação dentro do app (no lugar da caixa do navegador).
 * Uso: `const { confirmar, dialogo } = useConfirmacao()`; `if (!(await confirmar('...'))) return`;
 * e renderizar `{dialogo}` no componente.
 */
export function useConfirmacao(): { confirmar: (mensagem: string, perigo?: boolean) => Promise<boolean>; dialogo: ReactNode } {
  const [pendente, setPendente] = useState<Pendente | null>(null)

  const confirmar = useCallback(
    (mensagem: string, perigo = true) => new Promise<boolean>((resolver) => setPendente({ mensagem, perigo, resolver })),
    [],
  )

  const responder = (ok: boolean) => {
    pendente?.resolver(ok)
    setPendente(null)
  }

  // Esc cancela.
  useEffect(() => {
    if (!pendente) return
    const aoTeclar = (e: KeyboardEvent) => e.key === 'Escape' && responder(false)
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendente])

  const dialogo = pendente ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => responder(false)}>
      <div role="alertdialog" aria-modal="true" aria-describedby="confirmar-texto" className="cartao w-full max-w-sm space-y-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p id="confirmar-texto" className="whitespace-pre-line text-sm text-slate-800">{pendente.mensagem}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secundario" onClick={() => responder(false)}>Cancelar</button>
          <button type="button" autoFocus className={pendente.perigo ? 'btn-perigo' : 'btn-primario'} onClick={() => responder(true)}>
            Confirmar
          </button>
        </div>
      </div>
    </div>
  ) : null

  return { confirmar, dialogo }
}
