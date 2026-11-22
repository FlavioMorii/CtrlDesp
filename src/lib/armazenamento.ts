// Proteção da fila offline: pede ao navegador que não apague os dados locais (IndexedDB).
// No iPhone, o Safari pode limpar dados de sites pouco usados; instalado na tela inicial, o risco é bem menor.

export type SituacaoArmazenamento = 'persistente' | 'temporario' | 'indisponivel'

export async function pedirArmazenamentoPersistente(): Promise<SituacaoArmazenamento> {
  try {
    if (!navigator.storage?.persist) return 'indisponivel'
    if (await navigator.storage.persisted()) return 'persistente'
    return (await navigator.storage.persist()) ? 'persistente' : 'temporario'
  } catch {
    return 'indisponivel'
  }
}

/** True quando o app está aberto como app instalado (tela inicial), e não numa aba do navegador. */
export function appInstalado(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function ehIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}
