// Chama as funções do banco local como o PostgREST chamaria.
import pg from 'pg'

export const ADMIN = '00000000-0000-0000-0000-0000000000aa'
export const INTRUSO = '00000000-0000-0000-0000-0000000000bb'
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://postgres@127.0.0.1:54329/leilao',
  max: 60,
})

export async function chamar(fn, params = {}, sub = null) {
  if (!/^[a-z_]+$/.test(fn) || !Object.keys(params).every((k) => /^p_[a-z_]+$/.test(k))) throw new Error('chamada inválida')
  const c = await pool.connect()
  try {
    await c.query('begin')
    await c.query(`set local role ${sub ? 'authenticated' : 'anon'}`)
    if (sub) await c.query("select set_config('request.jwt.claim.sub', $1, true)", [sub])
    const nomes = Object.keys(params)
    const args = nomes.map((n, i) => `${n} => $${i + 1}`).join(', ')
    const r = await c.query(`select public.${fn}(${args}) as r`, nomes.map((n) => params[n]))
    await c.query('commit')
    return r.rows[0].r
  } catch (e) {
    await c.query('rollback')
    throw e
  } finally {
    c.release()
  }
}
