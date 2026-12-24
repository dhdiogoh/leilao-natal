import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'

export const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR')}`

type PropsBotao = ButtonHTMLAttributes<HTMLButtonElement> & {
  tipo?: 'principal' | 'suave' | 'perigo' | 'texto'
  ocupado?: boolean
}

export function Botao({ tipo = 'principal', ocupado, children, disabled, ...resto }: PropsBotao) {
  return (
    <button type="button" className={`botao ${tipo}`} disabled={disabled || ocupado} aria-busy={ocupado} {...resto}>
      {ocupado ? <span className="girando" aria-label="Aguarde" /> : children}
    </button>
  )
}

export function Campo({ rotulo, ...resto }: InputHTMLAttributes<HTMLInputElement> & { rotulo: string }) {
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <input {...resto} />
    </label>
  )
}

export function Etiqueta({ children }: { children: ReactNode }) {
  return (
    <div className="etiqueta">
      <svg className="cordao" viewBox="0 0 120 72" aria-hidden="true">
        <path d="M60 56C40 44 34 14 52 6s30 14 8 50M60 56C70 30 92 8 112 4" />
      </svg>
      <span className="furo" aria-hidden="true" />
      {children}
    </div>
  )
}

export function Folha({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  return (
    <div className="fundo-folha" onClick={(e) => e.target === e.currentTarget && fechar()}>
      <section className="folha" role="dialog" aria-modal="true" aria-label={titulo}>
        <header>
          <h2>{titulo}</h2>
          <Botao tipo="texto" onClick={fechar}>Fechar</Botao>
        </header>
        {children}
      </section>
    </div>
  )
}

export const Aviso = ({ children }: { children: ReactNode }) =>
  children ? <p className="aviso" role="alert">{children}</p> : null

export function Neve() {
  return (
    <div className="neve" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.09}s`, width: 4 + (i % 3) * 2, height: 4 + (i % 3) * 2 }} />
      ))}
    </div>
  )
}

// O saldo conta até o novo valor.
export function Saldo({ valor }: { valor: number }) {
  const [mostrado, setMostrado] = useState(valor)
  const atual = useRef(valor)
  useEffect(() => {
    const de = atual.current
    if (de === valor) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      atual.current = valor
      setMostrado(valor)
      return
    }
    const inicio = performance.now()
    let quadro = requestAnimationFrame(function passo(agora) {
      const t = Math.min(1, (agora - inicio) / 600)
      atual.current = Math.round(de + (valor - de) * (1 - (1 - t) ** 3))
      setMostrado(atual.current)
      if (t < 1) quadro = requestAnimationFrame(passo)
    })
    return () => cancelAnimationFrame(quadro)
  }, [valor])
  return <strong className="saldo" aria-live="polite" aria-label={reais(valor)}>{reais(mostrado)}</strong>
}
