import { useState, type FormEvent } from 'react'
import { atualizarCadastros } from '../lib/cadastros'
import { mensagemErro, supabase } from '../lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [entrando, setEntrando] = useState(false)

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setEntrando(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
    if (error) {
      setErro(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : mensagemErro(error))
      setEntrando(false)
      return
    }
    try {
      await atualizarCadastros()
    } catch (err) {
      setErro(mensagemErro(err))
    }
    setEntrando(false)
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={entrar} className="cartao w-full max-w-sm space-y-4">
        <div className="text-center">
          <img src="/pwa-192x192.png" alt="" className="mx-auto mb-2 h-16 w-16 rounded-2xl" />
          <h1 className="text-xl font-bold text-marca-800">Despesas da Família</h1>
        </div>
        {!navigator.onLine && <p className="rounded bg-amber-50 p-2 text-sm text-amber-800">Sem conexão. O primeiro acesso precisa de internet.</p>}
        <div>
          <label className="rotulo" htmlFor="email">E-mail</label>
          <input id="email" type="email" autoComplete="username" required className="campo" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="rotulo" htmlFor="senha">Senha</label>
          <input id="senha" type="password" autoComplete="current-password" required className="campo" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        <button className="btn-primario w-full py-3" disabled={entrando}>
          {entrando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  )
}
