import { useRef, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { admin } from '../lib/api'
import { uuid } from '../lib/sessao'
import { Botao, Campo, Folha, reais } from '../ui/ui'
import type { Ferramentas } from './AdminApp'

export function Ranking({ painel, ocupado, acao, confirmar }: Ferramentas) {
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [nome, setNome] = useState('')
  const [codigo, setCodigo] = useState('')
  const [cadastrando, setCadastrando] = useState(false)
  const novo = useRef({ nome: '', id: '' })
  const pessoa = painel.participantes.find((p) => p.id === escolhido)

  const cadastrar = async (e: FormEvent) => {
    e.preventDefault()
    if (novo.current.nome !== nome) novo.current = { nome, id: uuid() }
    if (await acao(() => admin.cadastrar(novo.current.id, nome))) setCadastrando(false)
  }

  return (
    <>
      <p className="apoio">{painel.participantes.length} no leilão</p>
      <ul className="lista">
        {painel.participantes.map((p, i) => (
          <li key={p.id}>
            <button type="button" onClick={() => { setEscolhido(p.id); setNome(p.nome); setCodigo('') }}>
              <i>{i + 1}</i>
              <span>{p.nome}{p.sem_celular && <small>sem celular</small>}</span>
              <b>{reais(p.saldo)}</b>
            </button>
          </li>
        ))}
        {!painel.participantes.length && <li className="vazio">Ninguém entrou ainda.</li>}
      </ul>
      <Botao tipo="suave" onClick={() => { setNome(''); setCadastrando(true) }}>Cadastrar quem está sem celular</Botao>

      {cadastrando && (
        <Folha titulo="Sem celular" fechar={() => setCadastrando(false)}>
          <form onSubmit={cadastrar}>
            <Campo rotulo="Nome" value={nome} maxLength={30} autoCapitalize="words" onChange={(e) => setNome(e.target.value)} />
            <Botao type="submit" ocupado={ocupado} disabled={nome.trim().length < 2}>Cadastrar</Botao>
          </form>
        </Folha>
      )}

      {pessoa && (
        <Folha titulo={pessoa.nome} fechar={() => setEscolhido(null)}>
          <p>Saldo: <b>{reais(pessoa.saldo)}</b></p>
          <form onSubmit={(e) => { e.preventDefault(); acao(() => admin.renomear(pessoa.id, nome)) }}>
            <Campo rotulo="Nome" value={nome} maxLength={30} onChange={(e) => setNome(e.target.value)} />
            <Botao type="submit" tipo="suave" ocupado={ocupado} disabled={nome.trim() === pessoa.nome || nome.trim().length < 2}>Salvar nome</Botao>
          </form>
          {codigo ? (
            <div className="recuperacao">
              <p>No celular da pessoa: aponte a câmera, ou abra o leilão, toque em "Já entrei antes" e digite:</p>
              <QRCodeSVG className="qr" value={`${location.origin}/recuperar/${codigo}`} size={220} marginSize={4} />
              <strong className="codigo">{codigo}</strong>
              <p className="apoio">Vale por 10 minutos, uma vez.</p>
            </div>
          ) : (
            <Botao tipo="suave" disabled={ocupado} onClick={() => acao(async () => setCodigo((await admin.recuperacao(pessoa.id)).codigo))}>
              {pessoa.sem_celular ? 'Passar para um celular' : 'Recuperar acesso'}
            </Botao>
          )}
          <Botao tipo="perigo" disabled={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Remover', texto: `Remover ${pessoa.nome}, com saldo de ${reais(pessoa.saldo)}?`, botao: 'Remover', perigo: true })) {
              if (await acao(() => admin.remover(pessoa.id))) setEscolhido(null)
            }
          }}>Remover</Botao>
        </Folha>
      )}
    </>
  )
}
