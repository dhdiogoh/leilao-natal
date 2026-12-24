import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import QrScanner from 'qr-scanner'
import { api, ErroApi, type VendaVista } from '../lib/api'
import { meuToken } from '../lib/sessao'
import { ir } from '../lib/rota'
import { mensagem } from '../lib/erros'
import { useAoVivo } from '../lib/useAoVivo'
import { Aviso, Botao, Campo, Etiqueta, Neve, reais } from '../ui/ui'

const inicio = () => ir('/', true)

export function Leitor({ ligarCamera }: { ligarCamera: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [ligada, setLigada] = useState(ligarCamera)
  const [erro, setErro] = useState('')
  const [codigo, setCodigo] = useState('')

  useEffect(() => {
    if (!ligada || !video.current) return
    let vivo = true
    const leitor = new QrScanner(
      video.current,
      ({ data }) => {
        if (!vivo) return
        try {
          const url = new URL(data)
          if (url.origin === location.origin && /^\/pagar\/[0-9a-f-]{36}$/i.test(url.pathname)) {
            vivo = false
            ir(url.pathname, true)
            return
          }
        } catch {
          /* não é um link */
        }
        setErro('Esse QR não é do leilão.')
      },
      { preferredCamera: 'environment', returnDetailedScanResult: true, highlightScanRegion: true },
    )
    leitor.start().catch(() => {
      if (!vivo) return
      setLigada(false)
      setErro('Não deu para abrir a câmera. Digite o código.')
    })
    return () => {
      vivo = false
      leitor.destroy()
    }
  }, [ligada])

  const continuar = (e: FormEvent) => {
    e.preventDefault()
    if (codigo.length === 4) ir(`/pagar/${codigo}`, true)
  }

  return (
    <main className="tela escura">
      <header className="topo">
        <Botao tipo="texto" onClick={inicio}>Voltar</Botao>
      </header>
      <div className="meio">
        <h1>Aponte para o QR</h1>
        {ligada ? (
          <div className="camera"><video ref={video} muted playsInline /></div>
        ) : (
          <Botao tipo="suave" onClick={() => { setErro(''); setLigada(true) }}>Abrir câmera</Botao>
        )}
        <Aviso>{erro}</Aviso>
        <form onSubmit={continuar}>
          <Campo rotulo="Ou digite o código de 4 números" value={codigo} inputMode="numeric" autoComplete="off"
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          <Botao type="submit" disabled={codigo.length !== 4}>Continuar</Botao>
        </form>
      </div>
    </main>
  )
}

export function Conferir({ referencia, aoMudar }: { referencia: string; aoMudar: () => void }) {
  const buscar = useCallback(() => api.verVenda(meuToken(), referencia), [referencia])
  const { dados: venda, erro, atualizar } = useAoVivo<VendaVista>(buscar, 4000)
  const [ocupado, setOcupado] = useState(false)
  const [falha, setFalha] = useState('')
  const [tentou, setTentou] = useState(false)
  const travado = useRef(false)

  // resposta nova do banco: some o aviso de falta de internet
  useEffect(() => setFalha((f) => (f === 'SEM_INTERNET' ? '' : f)), [venda])

  const pagar = async () => {
    if (travado.current || !venda) return
    travado.current = true
    setOcupado(true)
    setTentou(true)
    setFalha('')
    try {
      await api.pagar(meuToken(), venda.id)
    } catch (e) {
      setFalha(e instanceof ErroApi ? e.codigo : 'DESCONHECIDO')
    }
    await atualizar()
    aoMudar()
    setOcupado(false)
    travado.current = false
  }

  if (!venda) {
    const semRede = !erro || erro === 'SEM_INTERNET'
    return (
      <main className="tela escura centro">
        {semRede ? (
          <>
            <span className="girando grande" aria-label="Carregando" />
            {erro && <p>Sem internet. Tentando de novo.</p>}
          </>
        ) : (
          <>
            <h1>{mensagem(erro)}</h1>
            <Botao onClick={() => ir('/pagar', true)}>Digitar outro código</Botao>
          </>
        )}
        <Botao tipo="texto" onClick={inicio}>Voltar ao início</Botao>
      </main>
    )
  }

  if (venda.status !== 'pendente') {
    const paga = venda.status === 'paga'
    return (
      <main className="tela escura">
        {paga && tentou && <Neve />}
        <div className="meio">
          <Etiqueta>
            <h1>{paga ? 'Pago' : venda.status === 'cancelada' ? 'Venda cancelada' : 'Venda desfeita'}</h1>
            <p>{paga ? `${venda.presente} é seu.` : 'Nada foi cobrado por ela.'}</p>
            <p className="valor">{reais(venda.valor)}</p>
            <p className="apoio">Saldo agora: {reais(venda.saldo)}</p>
          </Etiqueta>
        </div>
        <div className="rodape"><Botao onClick={inicio}>Voltar ao início</Botao></div>
      </main>
    )
  }

  const resto = venda.saldo - venda.valor
  return (
    <main className="tela escura">
      <header className="topo">
        <Botao tipo="texto" onClick={inicio}>Voltar</Botao>
      </header>
      <div className="meio">
        <Etiqueta>
          <p className="apoio">Confira antes de pagar</p>
          <h1>{venda.presente}</h1>
          <strong className="saldo">{reais(venda.valor)}</strong>
          <p className="apoio">{resto >= 0 ? `Depois você fica com ${reais(resto)}` : 'Seu saldo não é suficiente'}</p>
        </Etiqueta>
        <Aviso>
          {falha === 'SEM_INTERNET' ? 'Sem internet. Vamos conferir se o pagamento passou.' : falha && mensagem(falha)}
        </Aviso>
      </div>
      <div className="rodape">
        <Botao ocupado={ocupado} disabled={resto < 0} onClick={pagar}>Pagar {reais(venda.valor)}</Botao>
      </div>
    </main>
  )
}
