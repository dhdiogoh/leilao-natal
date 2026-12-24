import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const configurado = !!url && !!chave

const criar = (opcoes: Parameters<typeof createClient>[2]) =>
  configurado ? createClient(url!, chave!, opcoes) : (null as unknown as SupabaseClient)

// Dois clientes: um login de organizador no mesmo aparelho nunca interfere no participante.
export const publico = criar({
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'leilao.publico' },
})
export const gestor = criar({ auth: { storageKey: 'leilao.admin', detectSessionInUrl: false } })
