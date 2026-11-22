interface Props {
  rotuloNome: string
  nome: string
  sigla: string
  placeholderNome?: string
  placeholderSigla?: string
  onNome: (v: string) => void
  onSigla: (v: string) => void
  autoFoco?: boolean
}

/** Nome + sigla opcional (até 3 caracteres, em maiúsculas), usada no lançamento no modo "Siglas". */
export default function CampoNomeSigla({ rotuloNome, nome, sigla, placeholderNome, placeholderSigla, onNome, onSigla, autoFoco }: Props) {
  return (
    <div className="grid grid-cols-[1fr_5.5rem] gap-2">
      <div>
        <label className="rotulo">{rotuloNome}</label>
        <input className="campo" autoFocus={autoFoco} value={nome} onChange={(e) => onNome(e.target.value)} placeholder={placeholderNome} />
      </div>
      <div>
        <label className="rotulo" title="Opcional, até 3 caracteres">Sigla</label>
        <input
          className="campo text-center uppercase"
          maxLength={3}
          autoCapitalize="characters"
          autoComplete="off"
          value={sigla}
          onChange={(e) => onSigla(e.target.value.toUpperCase())}
          placeholder={placeholderSigla ?? 'opc.'}
        />
      </div>
    </div>
  )
}
