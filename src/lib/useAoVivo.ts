import { useCallback, useEffect, useRef, useState } from 'react'
import { ErroApi } from './api'
import { publico } from './supabase'

const ouvintes = new Set<() => void>()
let ligado = false

function ligarCanal() {
  if (ligado) return
  ligado = true
  const avisar = () => ouvintes.forEach((f) => f())
  publico
    .channel('leilao')
    .on('broadcast', { event: 'mudou' }, avisar)
    .subscribe((status) => status === 'SUBSCRIBED' && avisar())
}

// Busca ao abrir, quando o banco avisa, ao voltar para o app e de tempos em tempos.
export function useAoVivo<T>(buscar: () => Promise<T>, intervalo: number, atrasoMax = 0) {
  const [dados, setDados] = useState<T | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const pedido = useRef(0)
  const aplicado = useRef(0)
  const funcao = useRef(buscar)
  funcao.current = buscar

  const atualizar = useCallback(async () => {
    const meu = ++pedido.current
    try {
      const d = await funcao.current()
      if (meu < aplicado.current) return
      aplicado.current = meu
      setDados(d)
      setErro(null)
    } catch (e) {
      if (meu < aplicado.current) return
      aplicado.current = meu
      setErro(e instanceof ErroApi ? e.codigo : 'DESCONHECIDO')
    }
  }, [])

  useEffect(() => {
    ligarCanal()
    let espera: ReturnType<typeof setTimeout>
    const aviso = () => {
      clearTimeout(espera)
      espera = setTimeout(atualizar, Math.random() * atrasoMax)
    }
    const voltou = () => {
      if (document.visibilityState === 'visible') atualizar()
    }
    ouvintes.add(aviso)
    atualizar()
    const relogio = setInterval(voltou, intervalo)
    document.addEventListener('visibilitychange', voltou)
    window.addEventListener('online', voltou)
    window.addEventListener('pageshow', voltou)
    return () => {
      ouvintes.delete(aviso)
      clearTimeout(espera)
      clearInterval(relogio)
      document.removeEventListener('visibilitychange', voltou)
      window.removeEventListener('online', voltou)
      window.removeEventListener('pageshow', voltou)
    }
  }, [atualizar, intervalo, atrasoMax])

  return { dados, erro, atualizar }
}
