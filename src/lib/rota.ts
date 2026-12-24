import { useSyncExternalStore } from 'react'

const ouvintes = new Set<() => void>()
const assinar = (f: () => void) => {
  ouvintes.add(f)
  window.addEventListener('popstate', f)
  return () => {
    ouvintes.delete(f)
    window.removeEventListener('popstate', f)
  }
}

export function ir(caminho: string, trocar = false) {
  history[trocar ? 'replaceState' : 'pushState'](null, '', caminho)
  ouvintes.forEach((f) => f())
}

export const useCaminho = () => useSyncExternalStore(assinar, () => location.pathname)
