import { useState, type MouseEvent } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AVISO_ALTERACOES, useRegistroAlteracoes } from '../lib/alteracoes'
import type { SituacaoBanco } from '../lib/versaoBanco'
import AtualizacaoApp from './AtualizacaoApp'
import { sairDoApp } from '../lib/auth'
import { useConfirmacao } from './Confirmar'
import { useOnline } from '../lib/online'
import { sincronizar, useContadorFila } from '../lib/sync'

const NAV = [
  { to: '/', rotulo: 'Lançar', icone: '＋', end: true },
  { to: '/despesas', rotulo: 'Despesas', icone: '☰' },
  { to: '/a-receber', rotulo: 'A receber', icone: '⇆' },
  { to: '/pendencias', rotulo: 'Pendências', icone: '⟳' },
  { to: '/cadastros', rotulo: 'Cadastros', icone: '⚙' },
]

/** Para onde o Voltar leva quando a tela foi aberta direto (link, recarga), sem tela anterior no app. */
function telaDeCima(caminho: string): string {
  if (caminho.startsWith('/despesas/') || caminho === '/buscar' || caminho === '/graficos') return '/despesas'
  if (caminho === '/mensagens') return '/'
  return '/cadastros'
}

export default function Layout({ erroCadastros, banco }: { erroCadastros: string | null; banco: SituacaoBanco | null }) {
  const online = useOnline()
  const { pendentes, erros } = useContadorFila()
  const [sincronizando, setSincronizando] = useState(false)
  const { confirmar, dialogo } = useConfirmacao()
  const location = useLocation()
  const navigate = useNavigate()
  const { temAlteracao, limpar } = useRegistroAlteracoes()
  // As telas da barra de baixo não têm Voltar; as demais (edição, cadastros, conferências…) têm, sempre visível no topo.
  const telaRaiz = NAV.some((n) => n.to === location.pathname)

  /** Sai da tela; com alterações não salvas, pergunta antes. */
  async function sair(ir: () => void) {
    if (temAlteracao() && !(await confirmar(AVISO_ALTERACOES))) return
    limpar()
    ir()
  }

  function voltar() {
    // Quem abriu a tela pode pedir a volta para outra (ex.: Conferência de fatura → alterar lançamento → Conferência).
    const retornar = (location.state as { retornar?: string } | null)?.retornar
    void sair(() => {
      if (retornar) navigate(retornar)
      else if (location.key !== 'default') navigate(-1)
      else navigate(telaDeCima(location.pathname), { replace: true })
    })
  }

  /** Links de navegação: com alterações não salvas, pergunta antes de trocar de tela. */
  const aoClicarLink = (to: string) => (e: MouseEvent) => {
    if (!temAlteracao()) return
    e.preventDefault()
    void sair(() => navigate(to))
  }

  async function sync() {
    setSincronizando(true)
    try {
      await sincronizar()
    } finally {
      setSincronizando(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col">
      {dialogo}
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
        <h1 className="min-w-0 flex-1 truncate text-base font-bold text-marca-800 sm:text-lg">ControleDespesas</h1>
        {!online && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-700">offline</span>}
        {(pendentes > 0 || erros > 0) && (
          <NavLink to="/pendencias" onClick={aoClicarLink('/pendencias')} className="flex gap-1 text-xs">
            {pendentes > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{pendentes} pendente{pendentes > 1 ? 's' : ''}</span>}
            {erros > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">{erros} com erro</span>}
          </NavLink>
        )}
        {!telaRaiz && (
          <button onClick={voltar} className="shrink-0 rounded-lg px-2 py-1 text-sm font-medium text-marca-800 hover:bg-marca-50" aria-label="Voltar">
            ‹ Voltar
          </button>
        )}
        <button onClick={sync} disabled={sincronizando || !online} className="rounded-lg px-2 py-1 text-lg text-marca-800 hover:bg-marca-50 disabled:opacity-40" title="Sincronizar agora" aria-label="Sincronizar agora">
          <span className={sincronizando ? 'inline-block animate-spin' : ''}>⟳</span>
        </button>
        <button onClick={() => void sairDoApp(confirmar)} className="rounded-lg px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50" title="Sair da conta neste aparelho">
          Sair
        </button>
      </header>
      <AtualizacaoApp />
      {banco && !banco.ok && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
          <strong>Banco desatualizado.</strong> No SQL Editor do Supabase, rode em ordem:{' '}
          {banco.faltando.map((f, i) => (
            <span key={f}>
              {i > 0 && ', '}
              <code className="rounded bg-red-100 px-1">supabase/migrations/{f}</code>
            </span>
          ))}
          . Depois recarregue o app.
        </div>
      )}
      {erroCadastros && !(banco && !banco.ok) && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">Não foi possível atualizar os cadastros: {erroCadastros}</div>
      )}
      <main className="flex-1 px-4 pb-24 pt-4">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto flex max-w-4xl">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} onClick={aoClicarLink(n.to)} className={({ isActive }) => `flex flex-1 flex-col items-center py-2 text-xs ${isActive ? 'text-marca-700' : 'text-slate-500'}`}>
              <span className="text-lg leading-none">{n.icone}</span>
              {n.rotulo}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
