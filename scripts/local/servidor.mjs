// Faz o papel do Supabase (login e RPC) em cima do banco local, só para testes. Sem Realtime.
import http from 'node:http'
import { chamar, ADMIN } from './rpc.mjs'

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const cabecalhos = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' }

http.createServer(async (req, res) => {
  const responder = (status, corpo) => { res.writeHead(status, cabecalhos); res.end(corpo === undefined ? '' : JSON.stringify(corpo)) }
  if (req.method === 'OPTIONS') return responder(204)
  let texto = ''
  for await (const parte of req) texto += parte
  const corpo = texto ? JSON.parse(texto) : {}
  const url = new URL(req.url, 'http://x')

  if (url.pathname === '/auth/v1/token') {
    if (corpo.password !== 'senha-local') return responder(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' })
    const exp = Math.floor(Date.now() / 1000) + 3600
    const user = { id: ADMIN, email: corpo.email, aud: 'authenticated', role: 'authenticated' }
    return responder(200, { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ADMIN, exp })}.eA`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user })
  }
  if (url.pathname === '/auth/v1/logout') return responder(204)

  const fn = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1]
  if (!fn) return responder(404, { message: 'nada aqui' })
  try {
    const token = (req.headers.authorization ?? '').split(' ')[1] ?? ''
    const sub = token.split('.').length === 3 ? JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub : null
    responder(200, await chamar(fn, corpo, sub))
  } catch (e) {
    responder(400, { message: e.message })
  }
}).listen(54320, '127.0.0.1', () => console.log('Supabase de mentira em http://127.0.0.1:54320'))
