// Fluxo completo no Chromium, só contra o ambiente local:
//   criar .env.production.local com VITE_SUPABASE_URL=http://127.0.0.1:54320 (.env.local NÃO vale);
//   scripts/local/banco.sh; node scripts/local/servidor.mjs &; npm run build; npx vite preview --port 4173 &
//   node scripts/teste-navegador.cjs <pasta-das-capturas>
// Contra o Supabase (apaga os dados no fim; nunca durante a festa): npm run build e preview, depois
//   ADMIN_EMAIL=.. ADMIN_SENHA=.. node scripts/teste-navegador.cjs <pasta>
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PNG } = require('pngjs')
const jsQR = require('jsqr')

const BASE = 'http://localhost:4173'
const FOTOS = process.argv[2] ?? '/tmp'
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin@teste.local'
const SENHA = process.env.ADMIN_SENHA ?? 'senha-local'
const remoto = !!process.env.ADMIN_EMAIL
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined
const avisos = []
const tela = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }
const erros = []
const ok = (t) => console.log('ok  ', t)

function lerQr(png) {
  const img = PNG.sync.read(png)
  return jsQR(new Uint8ClampedArray(img.data), img.width, img.height)?.data
}

// Vídeo falso para a câmera, com o QR no meio
function video(png, arquivo) {
  const img = PNG.sync.read(png)
  const L = 640, A = 480, y = Buffer.alloc(L * A, 128)
  const lado = 360, ox = (L - lado) / 2, oy = (A - lado) / 2
  for (let i = 0; i < lado; i++) for (let j = 0; j < lado; j++) {
    const sx = Math.floor((j / lado) * img.width), sy = Math.floor((i / lado) * img.height)
    y[(oy + i) * L + ox + j] = img.data[(sy * img.width + sx) * 4]
  }
  const uv = Buffer.alloc((L * A) / 2, 128)
  const quadro = Buffer.concat([Buffer.from('FRAME\n'), y, uv])
  fs.writeFileSync(arquivo, Buffer.concat([Buffer.from(`YUV4MPEG2 W${L} H${A} F15:1 Ip A1:1 C420jpeg\n`), ...Array(15).fill(quadro)]))
}

;(async () => {
  // trava: sem credenciais de teste remoto, o app compilado não pode apontar para o Supabase real
  if (!remoto && fs.readdirSync('dist/assets').some((f) => fs.readFileSync(`dist/assets/${f}`, 'utf8').includes('lsiycjsucylpujhcvnec'))) {
    throw new Error('O build aponta para o banco real. Crie .env.production.local apontando para o servidor local e compile de novo.')
  }
  const navegador = await chromium.launch({ proxy })
  const abrir = async (opcoes = {}) => {
    const ctx = await navegador.newContext({ ...tela, ...opcoes })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => erros.push(e.message))
    page.on('websocket', (ws) => ws.on('framereceived', (f) => String(f.payload).includes('mudou') && avisos.push(1)))
    page.on('console', (m) => {
      // sem Realtime e testes de queda de rede geram erros esperados
      if (m.type() === 'error' && !/websocket|ERR_INTERNET_DISCONNECTED|status of 400/i.test(m.text())) erros.push(m.text())
    })
    return page
  }
  const foto = (p, nome) => p.screenshot({ path: `${FOTOS}/${nome}.png` })
  const botao = (p, nome) => p.getByRole('button', { name: nome, exact: typeof nome === 'string' })
  const saldo = (p, v) => p.locator('.saldo', { hasText: `R$ ${v}` }).waitFor({ timeout: 15000 })

  // aviso do WhatsApp
  const zap = await abrir({ userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) WhatsApp/2.24' })
  await zap.goto(BASE)
  await zap.getByText('Abra no Safari ou no Chrome').waitFor()
  await foto(zap, 'whatsapp')
  ok('aviso dentro do WhatsApp')

  const gente = []
  for (const nome of ['Maria', 'João', 'Ana Beatriz']) {
    const p = await abrir()
    await p.goto(BASE)
    await p.getByLabel('Seu nome').fill(nome)
    if (nome === 'Maria') await foto(p, 'entrar')
    await botao(p, 'Entrar no leilão').click()
    await saldo(p, 500)
    gente.push(p)
  }
  const [maria, joao, ana] = gente
  await foto(maria, 'carteira')
  ok('3 participantes entraram com R$ 500')

  const repetido = await abrir()
  await repetido.goto(BASE)
  await repetido.getByLabel('Seu nome').fill('  maria ')
  await botao(repetido, 'Entrar no leilão').click()
  await repetido.getByRole('alert').filter({ hasText: 'Já tem alguém' }).waitFor()
  ok('nome repetido recusado')

  const adm = await abrir()
  await adm.goto(`${BASE}/admin`)
  await adm.getByLabel('E-mail').fill(EMAIL)
  await adm.getByLabel('Senha').fill('errada')
  await botao(adm, 'Entrar').click()
  await adm.getByText('E-mail ou senha errados.').waitFor()
  await adm.getByLabel('Senha').fill(SENHA)
  await botao(adm, 'Entrar').click()
  await adm.locator('.seletor').waitFor()
  ok('login do organizador')

  const vender = async (comprador, valor) => {
    await adm.locator('.abas button', { hasText: 'Vender' }).click()
    await adm.locator('.seletor').click()
    await adm.locator('.folha li button', { hasText: comprador }).click()
    await adm.getByLabel('Valor em reais').fill(String(valor))
    await botao(adm, 'Gerar QR').click()
    await adm.locator('.folha svg.qr').waitFor()
    const codigo = await adm.locator('.folha .codigo').innerText()
    await adm.waitForTimeout(350)
    const png = await adm.locator('.folha svg.qr').screenshot()
    return { codigo, png, url: lerQr(png) }
  }
  const fecharFolha = () => adm.locator('.folha header button').click()

  const v1 = await vender('Maria', 120)
  assert.match(v1.url, /^http:\/\/localhost:4173\/pagar\/[0-9a-f-]{36}\?c=\d{4}$/)
  assert.ok(v1.url.endsWith(v1.codigo))
  await foto(adm, 'admin-qr')
  ok('QR gerado, decodificado e apontando para a venda')

  const fora = await abrir()
  await fora.goto(v1.url)
  await fora.getByText('Abriu em outro navegador?').waitFor()
  await fora.locator('.codigo', { hasText: v1.codigo }).waitFor()
  await foto(fora, 'sem-sessao')
  ok('QR aberto em navegador sem sessão mostra o código')

  await maria.goto(v1.url)
  await botao(maria, 'Pagar R$ 120').waitFor()
  await saldo(maria, 120)
  await foto(maria, 'conferir')
  await botao(maria, 'Pagar R$ 120').dblclick()
  await maria.getByText('Presente 1 é seu.').waitFor()
  await foto(maria, 'pago')
  await maria.getByText('Saldo agora: R$ 380').waitFor()
  await adm.locator('.folha .selo').waitFor({ timeout: 15000 })
  ok('pagou pelo link com clique duplo, cobrou uma vez, tela do organizador virou Pago')
  await fecharFolha()

  await maria.goto(BASE)
  await saldo(maria, 380)
  await maria.reload()
  await saldo(maria, 380)
  ok('recarregou e continuou na conta')

  await maria.context().setOffline(true)
  await maria.evaluate(() => window.dispatchEvent(new Event('online')))
  await maria.getByText('Reconectando').waitFor({ timeout: 30000 })
  await saldo(maria, 380)
  await maria.context().setOffline(false)
  await maria.getByText('Reconectando').waitFor({ state: 'hidden', timeout: 30000 })
  ok('sem internet mantém o saldo na tela e volta sozinho')

  // câmera sem permissão -> código
  const v2 = await vender('João', 80)
  await fecharFolha()
  await botao(joao, 'Pagar').click()
  await joao.getByText('Não deu para abrir a câmera').waitFor({ timeout: 15000 })
  await foto(joao, 'sem-camera')
  await joao.getByLabel('Ou digite o código').fill(v2.codigo)
  await botao(joao, 'Continuar').click()
  await botao(joao, 'Pagar R$ 80').click()
  await joao.getByText('Presente 2 é seu.').waitFor()
  ok('sem câmera, pagou digitando o código')

  const v3 = await vender('João', 50)
  await ana.goto(`${BASE}/pagar/${v3.codigo}`)
  await ana.getByText('Essa venda é de outra pessoa.').waitFor()
  ok('outra pessoa não consegue pagar')

  // câmera lendo o QR de verdade (vídeo falso)
  video(v3.png, `${FOTOS}/camera.y4m`)
  const comCamera = await chromium.launch({ proxy, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${FOTOS}/camera.y4m`] })
  const cam = await (await comCamera.newContext({ ...tela, storageState: await joao.context().storageState(), permissions: ['camera'] })).newPage()
  cam.on('pageerror', (e) => erros.push(e.message))
  await cam.goto(BASE)
  await botao(cam, 'Pagar').click()
  await botao(cam, 'Pagar R$ 50').waitFor({ timeout: 20000 })
  await botao(cam, 'Pagar R$ 50').click()
  await cam.getByText('Presente 3 é seu.').waitFor()
  await comCamera.close()
  ok('câmera leu o QR e pagou')
  await fecharFolha()

  // cancelar na cara do comprador
  const v4 = await vender('Ana', 10)
  await ana.goto(v4.url)
  await botao(ana, 'Pagar R$ 10').waitFor()
  await botao(adm, 'Cancelar venda').click()
  await adm.locator('.folha').last().getByRole('button', { name: 'Cancelar venda' }).click()
  await ana.getByText('Venda cancelada').waitFor({ timeout: 15000 })
  ok('cancelamento aparece para o comprador')

  await adm.locator('.abas button', { hasText: 'Ranking' }).click()
  await adm.locator('.lista li', { hasText: 'Ana Beatriz' }).locator('b', { hasText: 'R$ 500' }).waitFor()
  await foto(adm, 'ranking')
  await adm.locator('.abas button', { hasText: 'Histórico' }).click()
  await adm.locator('li.venda', { hasText: 'Presente 1' }).getByRole('button', { name: 'Desfazer' }).click()
  await adm.locator('.folha').getByRole('button', { name: 'Desfazer' }).click()
  await adm.locator('li.venda', { hasText: 'Presente 1' }).getByText('Desfeita').waitFor()
  await foto(adm, 'historico')
  await maria.goto(BASE)
  await saldo(maria, 500)
  ok('desfez e o saldo voltou')

  // recuperação
  await adm.locator('.abas button', { hasText: 'Ranking' }).click()
  await adm.locator('.lista li button', { hasText: 'Maria' }).click()
  await botao(adm, 'Recuperar acesso').click()
  const rec = await adm.locator('.folha .codigo').innerText()
  await fecharFolha()
  const novo = await abrir()
  await novo.goto(BASE)
  await botao(novo, 'Já entrei antes').click()
  await novo.getByLabel('Código').fill(rec)
  await botao(novo, 'Recuperar').click()
  await saldo(novo, 500)
  await maria.getByLabel('Seu nome').waitFor({ timeout: 20000 })
  ok('recuperou a conta no aparelho novo e o antigo saiu')

  await adm.locator('.abas button', { hasText: 'Ajustes' }).click()
  await adm.getByText('Não muda depois da primeira venda.').waitFor()
  await botao(adm, 'Fechar entrada').click()
  await repetido.reload()
  await repetido.getByText('A entrada está fechada').waitFor()
  await foto(adm, 'ajustes')
  await adm.getByLabel('Digite ZERAR').fill('ZERAR')
  await botao(adm, 'Zerar tudo').click()
  await adm.locator('.folha').getByRole('button', { name: 'Apagar tudo' }).click()
  await joao.goto(BASE)
  await joao.getByLabel('Seu nome').waitFor({ timeout: 20000 })
  ok('fechou a entrada e zerou tudo')

  if (remoto) {
    assert.ok(avisos.length > 0, 'Realtime não chegou')
    ok(`tempo real funcionando (${avisos.length} avisos recebidos)`)
  }

  assert.deepEqual(erros, [])
  ok('console sem erros')
  await navegador.close()
})().catch((e) => { console.error(e); console.error(erros); process.exit(1) })
