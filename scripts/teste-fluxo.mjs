// Testa todas as regras de dinheiro com chamadas simultâneas.
// Local:    scripts/local/banco.sh && npm run teste:banco
// Supabase: SUPABASE_URL=.. SUPABASE_KEY=.. ADMIN_EMAIL=.. ADMIN_SENHA=.. npm run teste:banco
//           (apaga todos os participantes e vendas: nunca rodar durante a festa)
import { randomUUID as uuid } from 'node:crypto'
import assert from 'node:assert/strict'

const remoto = !!process.env.SUPABASE_URL
let anon, admin, intruso, fechar, acessoDireto

if (remoto) {
  const { createClient } = await import('@supabase/supabase-js')
  const novo = () => createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY, { auth: { persistSession: false } })
  const a = novo(), p = novo()
  const { error } = await a.auth.signInWithPassword({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_SENHA })
  if (error) throw error
  const via = (c) => async (fn, params) => {
    const { data, error } = await c.rpc(fn, params)
    if (error) throw new Error(error.message)
    return data
  }
  anon = via(p); admin = via(a); intruso = null
  acessoDireto = async () => {
    for (const t of ['config', 'admins', 'participantes', 'vendas', 'movimentos']) {
      const { data, error } = await p.from(t).select('*')
      assert.ok(error || data.length === 0, `anon leu ${t}`)
    }
  }
  fechar = async () => { await a.removeAllChannels(); await p.removeAllChannels() }
} else {
  const { chamar, pool, ADMIN, INTRUSO } = await import('./local/rpc.mjs')
  anon = (f, p) => chamar(f, p)
  admin = (f, p) => chamar(f, p, ADMIN)
  intruso = (f, p) => chamar(f, p, INTRUSO)
  acessoDireto = async () => {
    for (const papel of ['anon', 'authenticated']) {
      for (const t of ['config', 'admins', 'participantes', 'vendas', 'movimentos']) {
        const c = await pool.connect()
        try {
          await c.query(`begin; set local role ${papel}`)
          await assert.rejects(c.query(`select * from public.${t}`), /permission denied/, `${papel} leu ${t}`)
        } finally { await c.query('rollback'); c.release() }
      }
    }
  }
  fechar = () => pool.end()
}

let total = 0
async function teste(nome, fn) {
  await fn()
  total++
  console.log('ok  ', nome)
}
const erro = (p, codigo) => assert.rejects(p, (e) => e.message.includes(codigo), codigo)
const vezes = (n, fn) => Promise.all(Array.from({ length: n }, fn))
const estado = () => admin('admin_estado', {})
const pessoa = async (id) => (await estado()).participantes.find((p) => p.id === id)
const vender = (comprador, valor, direto = false, presente = 'Panetone', id = uuid()) =>
  admin('admin_criar_venda', { p_id: id, p_presente: presente, p_comprador: comprador, p_valor: valor, p_direto: direto })

await admin('admin_zerar', { p_confirma: 'ZERAR' })
await admin('admin_valor_inicial', { p_valor: 500 })

const nomes = ['Ana', 'Bruno', 'Carla', 'Davi', 'Elisa', 'Fábio', 'Gabi', 'Heitor', 'Iara', 'João', 'Karen', 'Lucas', 'Marta', 'Noé', 'Olívia']
const gente = nomes.map((nome) => ({ nome, token: uuid() }))

await teste('15 pessoas entram ao mesmo tempo com 500', async () => {
  const r = await Promise.all(gente.map((g) => anon('entrar', { p_token: g.token, p_nome: g.nome })))
  assert.ok(r.every((x) => x.saldo === 500))
  const e = await estado()
  assert.equal(e.participantes.length, 15)
  for (const g of gente) g.id = e.participantes.find((p) => p.nome === g.nome).id
})

await teste('nome repetido (acento, caixa e espaços) só passa uma vez', async () => {
  const r = await Promise.allSettled(['José  Maria', ' jose maria ', 'JOSÉ MARIA'].map((n) => anon('entrar', { p_token: uuid(), p_nome: n })))
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1)
  assert.ok(r.filter((x) => x.status === 'rejected').every((x) => x.reason.message.includes('NOME_EM_USO')))
  await erro(anon('entrar', { p_token: uuid(), p_nome: 'a' }), 'NOME_INVALIDO')
})

await teste('mesmo aparelho 5 vezes vira uma conta só', async () => {
  const token = uuid()
  await vezes(5, () => anon('entrar', { p_token: token, p_nome: 'Paula' }))
  assert.equal((await estado()).participantes.filter((p) => p.nome === 'Paula').length, 1)
})

await teste('valor inicial muda antes da primeira venda e vale para todos', async () => {
  await admin('admin_valor_inicial', { p_valor: 600 })
  assert.ok((await estado()).participantes.every((p) => p.saldo === 600))
  await admin('admin_valor_inicial', { p_valor: 500 })
})

await teste('10 vendas pagas ao mesmo tempo, cada uma 5 vezes: uma cobrança', async () => {
  const vendas = await Promise.all(gente.slice(0, 10).map((g) => vender(g.id, 100)))
  assert.equal(new Set(vendas.map((v) => v.codigo)).size, 10)
  const r = await Promise.all(vendas.map((v, i) => vezes(5, () => anon('pagar', { p_token: gente[i].token, p_venda: v.id }))))
  for (const cinco of r) {
    assert.equal(cinco.filter((x) => x.ja_paga === false).length, 1)
    assert.ok(cinco.every((x) => x.saldo === 400))
  }
  await erro(admin('admin_valor_inicial', { p_valor: 700 }), 'JA_HOUVE_VENDA')
})

await teste('criar a mesma venda 5 vezes cria uma, e direto cobra uma vez', async () => {
  const id = uuid()
  await vezes(5, () => vender(gente[10].id, 50, true, 'Vinho', id))
  assert.equal((await estado()).vendas.filter((v) => v.id === id).length, 1)
  assert.equal((await pessoa(gente[10].id)).saldo, 450)
})

await teste('outra pessoa não vê nem paga a venda', async () => {
  const v = await vender(gente[11].id, 80, false, 'Segredo')
  await erro(anon('pagar', { p_token: gente[12].token, p_venda: v.id }), 'VENDA_DE_OUTRA_PESSOA')
  await erro(anon('ver_venda', { p_token: gente[12].token, p_ref: v.codigo }), 'VENDA_DE_OUTRA_PESSOA')
  await erro(anon('ver_venda', { p_token: gente[11].token, p_ref: '0000' }), 'VENDA_NAO_ENCONTRADA')
  await erro(anon('ver_venda', { p_token: gente[11].token, p_ref: 'abc' }), 'VENDA_NAO_ENCONTRADA')
  await erro(anon('pagar', { p_token: uuid(), p_venda: v.id }), 'PARTICIPANTE_NAO_ENCONTRADO')
  assert.equal((await anon('ver_venda', { p_token: gente[11].token, p_ref: v.codigo })).presente, 'Segredo')
  await admin('admin_cancelar', { p_venda: v.id })
  await admin('admin_cancelar', { p_venda: v.id })
  await erro(anon('pagar', { p_token: gente[11].token, p_venda: v.id }), 'VENDA_CANCELADA')
  await erro(admin('admin_debitar', { p_venda: v.id }), 'VENDA_NAO_PENDENTE')
})

await teste('pagar e cancelar juntos: só um vence', async () => {
  for (let i = 0; i < 8; i++) {
    const g = gente[12]
    const antes = (await pessoa(g.id)).saldo
    const v = await vender(g.id, 10)
    await Promise.allSettled([anon('pagar', { p_token: g.token, p_venda: v.id }), admin('admin_cancelar', { p_venda: v.id })])
    const final = (await estado()).vendas.find((x) => x.id === v.id).status
    assert.equal((await pessoa(g.id)).saldo, final === 'paga' ? antes - 10 : antes)
  }
})

await teste('pagar e debitar direto juntos: uma cobrança', async () => {
  const g = gente[13]
  const v = await vender(g.id, 100)
  await Promise.all([anon('pagar', { p_token: g.token, p_venda: v.id }), admin('admin_debitar', { p_venda: v.id })])
  assert.equal((await pessoa(g.id)).saldo, 400)
})

await teste('desfazer 5 vezes devolve uma vez', async () => {
  const g = gente[14]
  const v = await vender(g.id, 200, true)
  await vezes(5, () => admin('admin_desfazer', { p_venda: v.id }))
  assert.equal((await pessoa(g.id)).saldo, 500)
  await erro(anon('pagar', { p_token: g.token, p_venda: v.id }), 'VENDA_DESFEITA')
})

await teste('saldo não fica negativo, nem somando vendas pendentes', async () => {
  const g = gente[14]
  await erro(vender(g.id, 501), 'SALDO_INSUFICIENTE')
  await erro(vender(g.id, 0), 'VALOR_INVALIDO')
  const r = await Promise.allSettled([vender(g.id, 300), vender(g.id, 300)])
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1)
  await erro(vender(g.id, 300, true), 'SALDO_INSUFICIENTE')
  const v = r.find((x) => x.status === 'fulfilled').value
  await erro(admin('admin_remover', { p_id: g.id }), 'TEM_VENDAS')
  await admin('admin_cancelar', { p_venda: v.id })
})

await teste('entrada fechada bloqueia só gente nova', async () => {
  await admin('admin_entrada', { p_aberta: false })
  await erro(anon('entrar', { p_token: uuid(), p_nome: 'Atrasado' }), 'ENTRADA_FECHADA')
  assert.equal((await anon('entrar', { p_token: gente[0].token, p_nome: 'Ana' })).saldo, 400)
  await admin('admin_cadastrar', { p_id: uuid(), p_nome: 'Pedrinho' })
  await admin('admin_entrada', { p_aberta: true })
})

await teste('criança sem celular, renomear e remover', async () => {
  const id = uuid()
  await vezes(3, () => admin('admin_cadastrar', { p_id: id, p_nome: 'Bia' }))
  assert.equal((await pessoa(id)).sem_celular, true)
  await erro(admin('admin_renomear', { p_id: id, p_nome: 'ANA' }), 'NOME_EM_USO')
  await admin('admin_renomear', { p_id: id, p_nome: 'Beatriz' })
  await admin('admin_remover', { p_id: id })
  await admin('admin_remover', { p_id: id })
  assert.equal(await pessoa(id), undefined)
  await admin('admin_cadastrar', { p_id: uuid(), p_nome: 'Beatriz' })
})

await teste('recuperar conta: mesmo saldo, aparelho antigo perde o acesso', async () => {
  const g = gente[0], novo = uuid()
  const { codigo } = await admin('admin_gerar_recuperacao', { p_id: g.id })
  await erro(anon('recuperar', { p_token: uuid(), p_codigo: '000000' }), 'CODIGO_INVALIDO')
  assert.equal((await anon('recuperar', { p_token: novo, p_codigo: codigo })).saldo, 400)
  assert.equal((await anon('recuperar', { p_token: novo, p_codigo: codigo })).saldo, 400)
  await erro(anon('recuperar', { p_token: uuid(), p_codigo: codigo }), 'CODIGO_INVALIDO')
  assert.equal((await anon('meu_estado', { p_token: g.token })).encontrado, false)
  assert.equal((await anon('meu_estado', { p_token: novo })).nome, 'Ana')
})

await teste('anon e usuário comum não acessam tabelas nem funções de admin', async () => {
  await acessoDireto()
  for (const quem of [anon, intruso].filter(Boolean)) {
    await assert.rejects(quem('admin_estado', {}), /NAO_AUTORIZADO|permission denied/)
    await assert.rejects(quem('admin_zerar', { p_confirma: 'ZERAR' }), /NAO_AUTORIZADO|permission denied/)
  }
  await assert.rejects(anon('_cobrar', { p_venda: uuid(), p_direto: true }), /permission denied|Could not find/)
})

await teste('saldo bate com os movimentos e ninguém fica negativo', async () => {
  const e = await estado()
  for (const p of e.participantes) {
    const gasto = e.vendas.filter((v) => v.comprador_id === p.id && v.status === 'paga').reduce((s, v) => s + v.valor, 0)
    assert.equal(p.saldo, 500 - gasto, p.nome)
    assert.ok(p.saldo >= 0)
  }
  if (!remoto) {
    const { pool } = await import('./local/rpc.mjs')
    const r = await pool.query(`select count(*)::int n from public.participantes p
      where saldo <> (select sum(valor) from public.movimentos m where m.participante_id = p.id)`)
    assert.equal(r.rows[0].n, 0)
  }
})

await teste('zerar exige confirmação e limpa tudo', async () => {
  await erro(admin('admin_zerar', { p_confirma: 'sim' }), 'CONFIRMACAO_INVALIDA')
  await admin('admin_zerar', { p_confirma: 'ZERAR' })
  const e = await estado()
  assert.equal(e.participantes.length + e.vendas.length, 0)
})

console.log(`\n${total} testes passaram (${remoto ? 'Supabase' : 'banco local'})`)
await fechar()
