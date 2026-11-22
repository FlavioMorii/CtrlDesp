import { useEffect, useState } from 'react'

/**
 * Como useState, mas guarda o valor em sessionStorage: ao sair da tela e voltar
 * (ex.: abrir uma despesa e voltar para a lista), o estado é mantido.
 */
export function useEstadoSessao<T>(chave: string, inicial: T | (() => T)) {
  const [valor, setValor] = useState<T>(() => {
    try {
      const salvo = sessionStorage.getItem(chave)
      if (salvo !== null) return JSON.parse(salvo) as T
    } catch {
      /* sem armazenamento: usa o inicial */
    }
    return typeof inicial === 'function' ? (inicial as () => T)() : inicial
  })
  useEffect(() => {
    try {
      sessionStorage.setItem(chave, JSON.stringify(valor))
    } catch {
      /* ignora */
    }
  }, [chave, valor])
  return [valor, setValor] as const
}
