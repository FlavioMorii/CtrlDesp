import { useEffect, useState } from 'react'

/**
 * Como useState, mas guarda o valor em sessionStorage: ao sair da tela e voltar
 * (ex.: abrir uma despesa e voltar para a lista), o estado é mantido.
 */
export function useEstadoSessao<T>(chave: string, inicial: T | (() => T)) {
  return useEstadoGuardado(() => sessionStorage, chave, inicial)
}

/**
 * Como useEstadoSessao, mas em localStorage: o valor continua guardado neste aparelho
 * mesmo depois de fechar o app (ex.: o último arquivo da conferência de fatura).
 */
export function useEstadoLocal<T>(chave: string, inicial: T | (() => T)) {
  return useEstadoGuardado(() => localStorage, chave, inicial)
}

function useEstadoGuardado<T>(armazenamento: () => Storage, chave: string, inicial: T | (() => T)) {
  const [valor, setValor] = useState<T>(() => {
    try {
      const salvo = armazenamento().getItem(chave)
      if (salvo !== null) return JSON.parse(salvo) as T
    } catch {
      /* sem armazenamento: usa o inicial */
    }
    return typeof inicial === 'function' ? (inicial as () => T)() : inicial
  })
  useEffect(() => {
    try {
      armazenamento().setItem(chave, JSON.stringify(valor))
    } catch {
      /* ignora */
    }
  }, [chave, valor])
  return [valor, setValor] as const
}
