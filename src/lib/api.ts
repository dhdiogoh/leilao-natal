import type { SupabaseClient } from '@supabase/supabase-js'
import { gestor, publico } from './supabase'

export class ErroApi extends Error {
  constructor(public codigo: string) {
    super(codigo)
  }
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Todas as funções que mudam dinheiro são idempotentes no banco, então repetir é seguro.
async function chamar<T>(cliente: SupabaseClient, fn: string, params: object): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    const controle = new AbortController()
    const relogio = setTimeout(() => controle.abort(), 8000)
    let falhaDeRede = true
    try {
      const { data, error, status } = await cliente.rpc(fn, params).abortSignal(controle.signal)
      if (!error) return data as T
      falhaDeRede = status === 0 || status >= 500 || status === 408 || status === 429
      if (!falhaDeRede) {
        if (/^[A-Z_]+$/.test(error.message)) throw new ErroApi(error.message)
        throw new ErroApi(status === 401 || status === 403 ? 'NAO_AUTORIZADO' : 'DESCONHECIDO')
      }
    } catch (e) {
      if (e instanceof ErroApi) throw e
    } finally {
      clearTimeout(relogio)
    }
    if (tentativa >= 3) throw new ErroApi('SEM_INTERNET')
    await esperar(400 * tentativa)
  }
}

export type Estado =
  | { encontrado: true; nome: string; saldo: number; entrada_aberta: boolean }
  | { encontrado: false; entrada_aberta: boolean }
export type Status = 'pendente' | 'paga' | 'cancelada' | 'desfeita'
export type VendaVista = { id: string; presente: string; valor: number; status: Status; saldo: number }
export type Participante = { id: string; nome: string; saldo: number; sem_celular: boolean }
export type Venda = {
  id: string
  codigo: string
  presente: string
  comprador_id: string
  comprador: string
  valor: number
  status: Status
  direto: boolean
  criada_em: string
}
export type Painel = {
  config: { valor_inicial: number; entrada_aberta: boolean }
  participantes: Participante[]
  vendas: Venda[]
}

const p = <T>(fn: string, params: object) => chamar<T>(publico, fn, params)
const a = <T = unknown>(fn: string, params: object = {}) => chamar<T>(gestor, fn, params)

export const api = {
  entrar: (token: string, nome: string) => p('entrar', { p_token: token, p_nome: nome }),
  estado: (token: string) => p<Estado>('meu_estado', { p_token: token }),
  verVenda: (token: string, ref: string) => p<VendaVista>('ver_venda', { p_token: token, p_ref: ref }),
  pagar: (token: string, venda: string) => p('pagar', { p_token: token, p_venda: venda }),
  recuperar: (token: string, codigo: string) => p('recuperar', { p_token: token, p_codigo: codigo }),
}

export const admin = {
  painel: () => a<Painel>('admin_estado'),
  criarVenda: (id: string, presente: string, comprador: string, valor: number, direto: boolean) =>
    a<Venda>('admin_criar_venda', { p_id: id, p_presente: presente, p_comprador: comprador, p_valor: valor, p_direto: direto }),
  debitar: (venda: string) => a('admin_debitar', { p_venda: venda }),
  cancelar: (venda: string) => a('admin_cancelar', { p_venda: venda }),
  desfazer: (venda: string) => a('admin_desfazer', { p_venda: venda }),
  valorInicial: (valor: number) => a('admin_valor_inicial', { p_valor: valor }),
  entrada: (aberta: boolean) => a('admin_entrada', { p_aberta: aberta }),
  cadastrar: (id: string, nome: string) => a('admin_cadastrar', { p_id: id, p_nome: nome }),
  renomear: (id: string, nome: string) => a('admin_renomear', { p_id: id, p_nome: nome }),
  remover: (id: string) => a('admin_remover', { p_id: id }),
  recuperacao: (id: string) => a<{ codigo: string }>('admin_gerar_recuperacao', { p_id: id }),
  zerar: (confirma: string) => a('admin_zerar', { p_confirma: confirma }),
}
