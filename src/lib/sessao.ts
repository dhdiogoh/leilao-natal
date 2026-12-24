const CHAVE = 'leilao.token'
const CACHE = 'leilao.cache'

export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function armazenamentoOk() {
  try {
    localStorage.setItem('leilao.teste', '1')
    localStorage.removeItem('leilao.teste')
    return true
  } catch {
    return false
  }
}

let memoria: string | null = null

// Gravado antes de chamar o banco: se a resposta se perder, a mesma conta volta.
export function meuToken(): string {
  try {
    const salvo = localStorage.getItem(CHAVE)
    if (salvo) return salvo
    const novo = memoria ?? uuid()
    localStorage.setItem(CHAVE, novo)
    return novo
  } catch {
    return (memoria ??= uuid())
  }
}

export type Cache = { nome: string; saldo: number }

export function lerCache(): Cache | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? 'null')
  } catch {
    return null
  }
}

export function gravarCache(c: Cache | null) {
  try {
    if (c) localStorage.setItem(CACHE, JSON.stringify(c))
    else localStorage.removeItem(CACHE)
  } catch {
    /* sem armazenamento: segue sem cache */
  }
}

export const navegadorEmbutido = () => /WhatsApp|FBAN|FBAV|Instagram|; wv\)/i.test(navigator.userAgent)
