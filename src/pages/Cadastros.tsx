import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCadastros } from '../lib/cadastros'
import { db, lerMeta, limparCache } from '../lib/localdb'
import { supabase } from '../lib/supabase'

export default function Cadastros() {
  const cad = useCadastros()
  const [saindo, setSaindo] = useState(false)
  const atualizadoEm = useLiveQuery(() => lerMeta<string>('cadastros_em'))

  async function sair() {
    const n = await db.fila.count()
    if (n > 0 && !window.confirm(`Há ${n} lançamento(s) ainda não enviado(s) neste aparelho. Ao sair, eles serão perdidos. Sair mesmo assim?`)) return
    if (n === 0 && !window.confirm('Sair do app neste aparelho?')) return
    setSaindo(true)
    await supabase.auth.signOut()
    await limparCache(true)
    window.location.href = '/'
  }

  const itens = [
    { to: '/formas', titulo: 'Formas de pagamento e contas', desc: 'Crédito, Pix, Débito… e as contas/cartões de cada uma' },
    { to: '/grupos', titulo: 'Grupos e subgrupos', desc: 'Categorias de despesa' },
    { to: '/responsaveis', titulo: 'Responsáveis', desc: 'Família e terceiros; seu responsável padrão' },
  ]

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h2 className="text-lg font-semibold">Cadastros</h2>
      {itens.map((i) => (
        <Link key={i.to} to={i.to} className="cartao block hover:border-marca-600">
          <span className="block font-medium">{i.titulo}</span>
          <span className="text-sm text-slate-500">{i.desc}</span>
        </Link>
      ))}
      <div className="cartao space-y-2 text-sm text-slate-600">
        <p>Conectado como <strong>{cad.perfil?.nome}</strong>.</p>
        {atualizadoEm && <p>Cadastros atualizados em {new Date(atualizadoEm).toLocaleString('pt-BR')}.</p>}
        <button className="btn-perigo" onClick={sair} disabled={saindo}>Sair</button>
      </div>
    </div>
  )
}
