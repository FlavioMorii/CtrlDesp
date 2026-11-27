import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { mensagemErro, supabase } from '../lib/supabase'

/** Tela exibida depois que o usuário abre o link de "esqueci minha senha" enviado por e-mail. */
export default function NovaSenha() {
  const { concluirRecuperacao } = useAuth()
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha.length < 6) return setErro('A senha precisa ter pelo menos 6 caracteres.')
    if (senha !== confirmacao) return setErro('As senhas não conferem.')
    setSalvando(true)
    const { error } = await supabase.auth.updateUser({ password: senha })
    setSalvando(false)
    if (error) return setErro(mensagemErro(error))
    concluirRecuperacao()
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={salvar} className="cartao w-full max-w-sm space-y-4">
        <div className="text-center">
          <h1 className="text-xl font-bold text-marca-800">Criar nova senha</h1>
          <p className="mt-1 text-sm text-slate-600">Escolha a senha que você vai usar a partir de agora.</p>
        </div>
        <div>
          <label className="rotulo" htmlFor="nova-senha">Nova senha</label>
          <input id="nova-senha" type="password" autoComplete="new-password" required minLength={6} className="campo" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>
        <div>
          <label className="rotulo" htmlFor="confirmar-senha">Confirmar nova senha</label>
          <input id="confirmar-senha" type="password" autoComplete="new-password" required minLength={6} className="campo" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
        </div>
        {erro && <p className="text-sm text-red-700">{erro}</p>}
        <button className="btn-primario w-full py-3" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar nova senha'}
        </button>
      </form>
    </div>
  )
}
