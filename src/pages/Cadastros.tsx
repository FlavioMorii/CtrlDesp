import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { appInstalado, ehIOS, pedirArmazenamentoPersistente, type SituacaoArmazenamento } from '../lib/armazenamento'
import { useCadastros } from '../lib/cadastros'
import { db, lerMeta, limparCache } from '../lib/localdb'
import { supabase } from '../lib/supabase'

export default function Cadastros() {
  const cad = useCadastros()
  const [saindo, setSaindo] = useState(false)
  const atualizadoEm = useLiveQuery(() => lerMeta<string>('cadastros_em'))
  const [armazenamento, setArmazenamento] = useState<SituacaoArmazenamento | null>(null)
  useEffect(() => {
    void pedirArmazenamentoPersistente().then(setArmazenamento)
  }, [])
  const instalado = appInstalado()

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
      <div className="cartao space-y-1 text-sm text-slate-600">
        <h3 className="font-medium text-slate-800">Este aparelho</h3>
        <p>{instalado ? '✓ App instalado na tela inicial.' : 'App aberto no navegador (não instalado).'}</p>
        <p>
          {armazenamento === 'persistente'
            ? '✓ Dados locais protegidos contra limpeza automática.'
            : armazenamento === 'temporario'
              ? 'Os dados locais podem ser limpos pelo navegador se o app ficar sem uso.'
              : armazenamento === 'indisponivel'
                ? 'Este navegador não informa a proteção dos dados locais.'
                : 'Verificando proteção dos dados locais…'}
        </p>
        {!instalado && (
          <p className="rounded bg-amber-50 p-2 text-amber-800">
            {ehIOS()
              ? 'No iPhone, instale o app: no Safari, toque em Compartilhar → "Adicionar à Tela de Início". Assim os lançamentos offline ficam protegidos.'
              : 'Dica: instale o app (menu do navegador → "Instalar app") para abrir mais rápido e proteger os lançamentos offline.'}
          </p>
        )}
      </div>
      <div className="cartao space-y-2 text-sm text-slate-600">
        <p>Conectado como <strong>{cad.perfil?.nome}</strong>.</p>
        {atualizadoEm && <p>Cadastros atualizados em {new Date(atualizadoEm).toLocaleString('pt-BR')}.</p>}
        <button className="btn-perigo" onClick={sair} disabled={saindo}>Sair</button>
      </div>
    </div>
  )
}
