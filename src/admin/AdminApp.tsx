import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { admin, ErroApi, type Painel } from '../lib/api'
import { gestor } from '../lib/supabase'
import { mensagem } from '../lib/erros'
import { useAoVivo } from '../lib/useAoVivo'
import { Aviso, Botao, Campo, Folha } from '../ui/ui'
import { Vender } from './Vender'
import { Ranking } from './Ranking'
import { Historico } from './Historico'
import { Ajustes } from './Ajustes'

export type Pedido = { titulo: string; texto: string; botao: string; perigo?: boolean }
export type Ferramentas = {
  painel: Painel
  ocupado: boolean
  // devolve true se deu certo
  acao: (chamada: () => Promise<unknown>) => Promise<boolean>
  confirmar: (p: Pedido) => Promise<boolean>
}

export function AdminApp() {
  const [logado, setLogado] = useState<boolean | null>(null)

  useEffect(() => {
    document.body.classList.add('claro')
    gestor.auth.getSession().then(({ data }) => setLogado(!!data.session))
    const { data } = gestor.auth.onAuthStateChange((_, sessao) => setLogado(!!sessao))
    return () => {
      document.body.classList.remove('claro')
      data.subscription.unsubscribe()
    }
  }, [])

  if (logado === null) return <main className="tela centro"><span className="girando grande" /></main>
  return logado ? <Painelzinho /> : <Login />
}

const sair = () => gestor.auth.signOut({ scope: 'local' })

function Login() {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setOcupado(true)
    setErro('')
    const { error } = await gestor.auth.signInWithPassword({ email: email.trim(), password: senha })
    if (error) setErro(error.status === 400 ? 'E-mail ou senha errados.' : 'Não deu para entrar. Confira a internet.')
    setOcupado(false)
  }
  return (
    <main className="tela">
      <div className="meio">
        <h1>Organizador</h1>
        <form onSubmit={enviar}>
          <Campo rotulo="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
          <Campo rotulo="Senha" type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" />
          <Aviso>{erro}</Aviso>
          <Botao type="submit" ocupado={ocupado} disabled={!email || !senha}>Entrar</Botao>
        </form>
      </div>
    </main>
  )
}

const abas = ['Vender', 'Ranking', 'Histórico', 'Ajustes'] as const

const icones = [
  'M20 12l-8 8-9-9V3h8zM7.5 7.5h.01',
  'M5 20V11M12 20V4M19 20v-6',
  'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
]

function Painelzinho() {
  const buscar = useCallback(() => admin.painel(), [])
  const { dados, erro, atualizar } = useAoVivo<Painel>(buscar, 5000)
  const [aba, setAba] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const [falha, setFalha] = useState('')
  const [pedido, setPedido] = useState<Pedido | null>(null)
  const responder = useRef<(v: boolean) => void>(() => {})
  const travado = useRef(false)

  const acao = async (chamada: () => Promise<unknown>) => {
    if (travado.current) return false
    travado.current = true
    setOcupado(true)
    setFalha('')
    let ok = true
    try {
      await chamada()
    } catch (e) {
      ok = false
      setFalha(mensagem(e instanceof ErroApi ? e.codigo : ''))
    }
    await atualizar()
    travado.current = false
    setOcupado(false)
    return ok
  }

  const confirmar = (p: Pedido) =>
    new Promise<boolean>((r) => {
      responder.current = r
      setPedido(p)
    })
  const fechar = (v: boolean) => {
    setPedido(null)
    responder.current(v)
  }

  if (erro === 'NAO_AUTORIZADO') {
    return (
      <main className="tela centro">
        <h1>Sem permissão</h1>
        <p>{mensagem(erro)}</p>
        <Botao onClick={sair}>Sair</Botao>
      </main>
    )
  }
  if (!dados) {
    return (
      <main className="tela centro">
        <span className="girando grande" aria-label="Carregando" />
        {erro && <p>{mensagem(erro)}</p>}
        <Botao tipo="texto" onClick={sair}>Sair</Botao>
      </main>
    )
  }

  const f: Ferramentas = { painel: dados, ocupado, acao, confirmar }
  const Tela = [Vender, Ranking, Historico, Ajustes][aba]

  return (
    <>
      <main className="tela painel">
        {erro && <p className="reconectando" role="status">Reconectando</p>}
        <h1>{abas[aba]}</h1>
        <Tela {...f} />
      </main>
      {falha && (
        <button type="button" className="torrada" role="alert" onClick={() => setFalha('')}>
          {falha} <span>Toque para fechar</span>
        </button>
      )}
      <nav className="abas">
        {abas.map((nome, i) => (
          <button type="button" key={nome} aria-current={i === aba ? 'page' : undefined} onClick={() => { setAba(i); setFalha(''); scrollTo(0, 0) }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icones[i]} /></svg>
            {nome}
          </button>
        ))}
      </nav>
      {pedido && (
        <Folha titulo={pedido.titulo} fechar={() => fechar(false)}>
          <p>{pedido.texto}</p>
          <Botao tipo={pedido.perigo ? 'perigo' : 'principal'} onClick={() => fechar(true)}>{pedido.botao}</Botao>
        </Folha>
      )}
    </>
  )
}
