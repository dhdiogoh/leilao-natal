import { useState, type FormEvent } from 'react'
import { api, ErroApi } from '../lib/api'
import { armazenamentoOk, meuToken } from '../lib/sessao'
import { mensagem } from '../lib/erros'
import { Aviso, Botao, Campo, Etiqueta } from '../ui/ui'

const dicaNavegador = 'Use o Safari ou o Chrome, não o navegador do WhatsApp.'

function useEnvio(aoEntrar: () => Promise<void>) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const enviar = async (e: FormEvent, chamada: () => Promise<unknown>) => {
    e.preventDefault()
    if (ocupado) return
    setOcupado(true)
    setErro('')
    try {
      await chamada()
      await aoEntrar()
    } catch (x) {
      setErro(mensagem(x instanceof ErroApi ? x.codigo : ''))
    }
    setOcupado(false)
  }
  return { ocupado, erro, enviar }
}

export function Entrar({ aberta, aoEntrar, recuperar }: { aberta: boolean; aoEntrar: () => Promise<void>; recuperar: () => void }) {
  const [nome, setNome] = useState('')
  const { ocupado, erro, enviar } = useEnvio(aoEntrar)
  const semArmazenamento = !armazenamentoOk()

  return (
    <main className="tela escura">
      <div className="meio">
        <h1>Leilão de Natal</h1>
        {aberta ? (
          <form onSubmit={(e) => enviar(e, () => api.entrar(meuToken(), nome))}>
            <Campo rotulo="Seu nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={30}
              autoComplete="given-name" autoCapitalize="words" enterKeyHint="go" />
            <Aviso>{semArmazenamento ? 'Você está em aba anônima. Abra uma aba normal para não perder o saldo.' : erro}</Aviso>
            <Botao type="submit" ocupado={ocupado} disabled={nome.trim().length < 2 || semArmazenamento}>
              Entrar no leilão
            </Botao>
          </form>
        ) : (
          <p>A entrada está fechada. Fale com o Marquinhos.</p>
        )}
        <Botao tipo="texto" onClick={recuperar}>Já entrei antes</Botao>
      </div>
      <p className="rodape apoio">{dicaNavegador}</p>
    </main>
  )
}

export function Recuperar({ codigoInicial = '', aoEntrar, voltar }: { codigoInicial?: string; aoEntrar: () => Promise<void>; voltar: () => void }) {
  const [codigo, setCodigo] = useState(codigoInicial)
  const { ocupado, erro, enviar } = useEnvio(aoEntrar)
  return (
    <main className="tela escura">
      <div className="meio">
        <h1>Recuperar minha conta</h1>
        <p>Peça ao Marquinhos um código de 6 números.</p>
        <form onSubmit={(e) => enviar(e, () => api.recuperar(meuToken(), codigo))}>
          <Campo rotulo="Código" value={codigo} inputMode="numeric" autoComplete="off"
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          <Aviso>{erro}</Aviso>
          <Botao type="submit" ocupado={ocupado} disabled={codigo.length !== 6}>Recuperar</Botao>
        </form>
        <Botao tipo="texto" onClick={voltar}>Voltar</Botao>
      </div>
    </main>
  )
}

export function SemSessao({ novo, recuperar }: { novo: () => void; recuperar: () => void }) {
  const codigo = new URLSearchParams(location.search).get('c')
  return (
    <main className="tela escura">
      <div className="meio">
        <h1>Abriu em outro navegador?</h1>
        <p>Abra o leilão no navegador em que você entrou, toque em Pagar e digite o código.</p>
        {codigo && /^\d{4}$/.test(codigo) && (
          <Etiqueta>
            <p className="apoio">Código da venda</p>
            <strong className="codigo">{codigo}</strong>
          </Etiqueta>
        )}
        <Botao tipo="texto" onClick={recuperar}>Já entrei antes e perdi o acesso</Botao>
        <Botao tipo="texto" onClick={novo}>Ainda não entrei no leilão</Botao>
      </div>
    </main>
  )
}

export function AvisoNavegador({ continuar }: { continuar: () => void }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = () =>
    navigator.clipboard?.writeText(location.href).then(() => setCopiado(true)).catch(() => {})
  return (
    <main className="tela escura">
      <div className="meio">
        <h1>Abra no Safari ou no Chrome</h1>
        <p>Dentro do WhatsApp você pode perder o saldo e a câmera não funciona.</p>
        <p>Toque nos três pontinhos ou no ícone de bússola e escolha abrir no navegador. Ou copie o link e cole no Safari ou no Chrome.</p>
        <p className="link">{location.href}</p>
        <Botao onClick={copiar}>{copiado ? 'Link copiado' : 'Copiar link'}</Botao>
        <Botao tipo="texto" onClick={continuar}>Já estou no navegador certo</Botao>
      </div>
    </main>
  )
}
