import { forwardRef, type InputHTMLAttributes } from 'react'
import { mascararValor } from '../lib/dinheiro'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string
  onValor: (texto: string) => void
  permitirNegativo?: boolean
}

/** Campo de valor em reais: os dígitos entram pela direita, já com as 2 casas decimais. */
const CampoValor = forwardRef<HTMLInputElement, Props>(function CampoValor({ value, onValor, permitirNegativo, ...resto }, ref) {
  return (
    <input
      ref={ref}
      inputMode={permitirNegativo ? 'decimal' : 'numeric'}
      autoComplete="off"
      {...resto}
      value={value}
      onChange={(e) => onValor(mascararValor(e.target.value, value, permitirNegativo))}
    />
  )
})

export default CampoValor
