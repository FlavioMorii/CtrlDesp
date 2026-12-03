import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { ProvedorAlteracoes } from './lib/alteracoes'
import { pedirArmazenamentoPersistente } from './lib/armazenamento'
import { useAuth } from './lib/auth'
import { atualizarCadastros, useCadastros } from './lib/cadastros'
import { mensagemErro, supabaseConfigurado } from './lib/supabase'
import { aoSincronizar, sincronizar } from './lib/sync'
import { verificarBanco, type SituacaoBanco } from './lib/versaoBanco'
import AReceber from './pages/AReceber'
import Cadastros from './pages/Cadastros'
import Despesas from './pages/Despesas'
import EditarDespesa from './pages/EditarDespesa'
import FormasPagamento from './pages/FormasPagamento'
import Grupos from './pages/Grupos'
import Lancar from './pages/Lancar'
import Buscar from './pages/Buscar'
import Graficos from './pages/Graficos'
import Login from './pages/Login'
import Mensagens from './pages/Mensagens'
import Recorrentes from './pages/Recorrentes'
import Eventos from './pages/Eventos'
import Conferencia from './pages/Conferencia'
import ConferenciaFatura from './pages/ConferenciaFatura'
import NovaSenha from './pages/NovaSenha'
import Pendencias from './pages/Pendencias'
import Responsaveis from './pages/Responsaveis'

export default function App() {
  const { sessao, carregando, recuperando } = useAuth()
  const cad = useCadastros()
  const qc = useQueryClient()
  const [erroCadastros, setErroCadastros] = useState<string | null>(null)
  const [banco, setBanco] = useState<SituacaoBanco | null>(null)

  // Protege a fila offline contra limpeza automática do navegador.
  useEffect(() => {
    void pedirArmazenamentoPersistente()
  }, [])

  // Ao abrir com sessão e a cada volta da conexão: atualiza cadastros e envia a fila.
  useEffect(() => {
    if (!sessao) return
    const atualizar = () => {
      if (!navigator.onLine) return
      verificarBanco().then(setBanco).catch(() => setBanco(null))
      atualizarCadastros()
        .then(() => setErroCadastros(null))
        .catch((e) => setErroCadastros(mensagemErro(e)))
        .finally(() => void sincronizar())
    }
    atualizar()
    window.addEventListener('online', atualizar)
    return () => window.removeEventListener('online', atualizar)
  }, [sessao?.user.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => aoSincronizar(() => void qc.invalidateQueries()), [qc])

  if (!supabaseConfigurado) {
    return (
      <div className="mx-auto max-w-md p-6">
        <h1 className="mb-2 text-xl font-bold">Configuração pendente</h1>
        <p>
          Crie o arquivo <code>.env</code> (veja <code>.env.example</code>) com <code>VITE_SUPABASE_URL</code> e{' '}
          <code>VITE_SUPABASE_ANON_KEY</code> e reinicie o servidor.
        </p>
      </div>
    )
  }

  if (carregando || !cad.carregado) return <div className="p-6 text-center text-slate-500">Carregando…</div>

  // Veio do link de "esqueci minha senha": define a nova senha antes de entrar no app.
  if (sessao && recuperando) return <NovaSenha />

  // Sem sessão: só entra no modo offline se já houver cadastros em cache neste aparelho.
  const modoOffline = !sessao && !navigator.onLine && !!cad.perfil
  if (!sessao && !modoOffline) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route
        element={
          <ProvedorAlteracoes>
            <Layout erroCadastros={erroCadastros} banco={banco} />
          </ProvedorAlteracoes>
        }
      >
        <Route index element={<Lancar />} />
        <Route path="despesas" element={<Despesas />} />
        <Route path="despesas/:id" element={<EditarDespesa />} />
        <Route path="pendencias" element={<Pendencias />} />
        <Route path="a-receber" element={<AReceber />} />
        <Route path="cadastros" element={<Cadastros />} />
        <Route path="formas" element={<FormasPagamento />} />
        <Route path="contas" element={<Navigate to="/formas" replace />} />
        <Route path="grupos" element={<Grupos />} />
        <Route path="responsaveis" element={<Responsaveis />} />
        <Route path="buscar" element={<Buscar />} />
        <Route path="graficos" element={<Graficos />} />
        <Route path="mensagens" element={<Mensagens />} />
        <Route path="recorrentes" element={<Recorrentes />} />
        <Route path="eventos" element={<Eventos />} />
        <Route path="conferencia" element={<Conferencia />} />
        <Route path="conferencia-fatura" element={<ConferenciaFatura />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
