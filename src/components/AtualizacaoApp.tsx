import { useRegisterSW } from 'virtual:pwa-register/react'

const UMA_HORA = 60 * 60 * 1000

/**
 * Aviso de nova versão do app. A atualização só acontece quando o usuário toca em "Atualizar",
 * para nunca recarregar a página no meio de um lançamento.
 */
export default function AtualizacaoApp() {
  const {
    needRefresh: [temNovaVersao, setTemNovaVersao],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registro) {
      // O app costuma ficar aberto por dias no celular: verifica novas versões a cada hora.
      if (registro) setInterval(() => void registro.update().catch(() => {}), UMA_HORA)
    },
  })

  if (!temNovaVersao) return null
  return (
    <div className="flex items-center gap-2 border-b border-marca-200 bg-marca-50 px-4 py-2 text-sm text-marca-900">
      <span className="flex-1">Nova versão do app disponível.</span>
      <button className="btn-secundario py-1 text-sm" onClick={() => setTemNovaVersao(false)}>Depois</button>
      <button className="btn-primario py-1 text-sm" onClick={() => void updateServiceWorker(true)}>Atualizar</button>
    </div>
  )
}
