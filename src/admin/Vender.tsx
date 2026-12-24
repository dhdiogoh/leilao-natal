import { useRef, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { admin, type Venda } from '../lib/api'
import { uuid } from '../lib/sessao'
import { Botao, Campo, Etiqueta, Folha, reais } from '../ui/ui'
import type { Ferramentas } from './AdminApp'

export function Vender({ painel, ocupado, acao, confirmar }: Ferramentas) {
  const [presente, setPresente] = useState('')
  const [comprador, setComprador] = useState('')
  const [busca, setBusca] = useState('')
  const [valor, setValor] = useState('')
  const [escolhendo, setEscolhendo] = useState(false)
  const [aberta, setAberta] = useState<string | null>(null)
  const tentativa = useRef({ chave: '', id: '' })

  const pendentes = painel.vendas.filter((v) => v.status === 'pendente')
  const livre = (id: string, saldo: number) =>
    saldo - pendentes.filter((v) => v.comprador_id === id).reduce((s, v) => s + v.valor, 0)
  const pessoa = painel.participantes.find((p) => p.id === comprador)
  const numero = Number(valor)
  const passou = !!pessoa && numero > livre(pessoa.id, pessoa.saldo)
  const pronto = !!presente.trim() && !!pessoa && numero > 0 && !passou
  const venda = painel.vendas.find((v) => v.id === aberta)

  const criar = async (direto: boolean) => {
    if (!pronto) return
    if (direto && !(await confirmar({ titulo: 'Debitar direto', texto: `Tirar ${reais(numero)} de ${pessoa.nome} por ${presente.trim()}?`, botao: 'Debitar' }))) return
    // mesmo pedido repetido usa o mesmo id e nunca vira duas vendas
    const chave = JSON.stringify([presente, comprador, numero, direto])
    if (tentativa.current.chave !== chave) tentativa.current = { chave, id: uuid() }
    const { id } = tentativa.current
    if (await acao(() => admin.criarVenda(id, presente, comprador, numero, direto))) {
      tentativa.current = { chave: '', id: '' }
      setPresente('')
      setComprador('')
      setValor('')
      setAberta(id)
    }
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    criar(false)
  }

  const filtro = painel.participantes
    .filter((p) => p.nome.toLocaleLowerCase('pt-BR').includes(busca.toLocaleLowerCase('pt-BR')))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  return (
    <>
      <form className="cartao" onSubmit={enviar}>
        <Campo rotulo="Presente" value={presente} maxLength={60} autoCapitalize="sentences" onChange={(e) => setPresente(e.target.value)} />
        <div className="campo">
          <span>Comprador</span>
          <button type="button" className="seletor" onClick={() => { setBusca(''); setEscolhendo(true) }}>
            {pessoa ? `${pessoa.nome} (tem ${reais(livre(pessoa.id, pessoa.saldo))})` : 'Escolher'}
          </button>
        </div>
        <Campo rotulo="Valor em reais" value={valor} inputMode="numeric" onChange={(e) => setValor(e.target.value.replace(/\D/g, '').slice(0, 7))} />
        {passou && <p className="aviso">{pessoa.nome} só tem {reais(livre(pessoa.id, pessoa.saldo))} livre.</p>}
        <Botao type="submit" ocupado={ocupado} disabled={!pronto}>Gerar QR</Botao>
        <Botao tipo="suave" disabled={!pronto || ocupado} onClick={() => criar(true)}>Debitar direto</Botao>
      </form>

      {pendentes.length > 0 && (
        <>
          <h2>Aguardando pagamento</h2>
          <ul className="lista">
            {pendentes.map((v) => (
              <li key={v.id}>
                <button type="button" onClick={() => setAberta(v.id)}>
                  <span>{v.presente}<small>{v.comprador}, código {v.codigo}</small></span>
                  <b>{reais(v.valor)}</b>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {escolhendo && (
        <Folha titulo="Comprador" fechar={() => setEscolhendo(false)}>
          <Campo rotulo="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <ul className="lista">
            {filtro.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => { setComprador(p.id); setEscolhendo(false) }}>
                  <span>{p.nome}</span>
                  <b>{reais(livre(p.id, p.saldo))}</b>
                </button>
              </li>
            ))}
            {!filtro.length && <li className="vazio">Ninguém com esse nome.</li>}
          </ul>
        </Folha>
      )}

      {venda && <TelaQr venda={venda} fechar={() => setAberta(null)} ocupado={ocupado} acao={acao} confirmar={confirmar} />}
    </>
  )
}

function TelaQr({ venda, fechar, ocupado, acao, confirmar }: { venda: Venda; fechar: () => void } & Pick<Ferramentas, 'ocupado' | 'acao' | 'confirmar'>) {
  const resumo = `${venda.presente}, ${venda.comprador}, ${reais(venda.valor)}`
  return (
    <Folha titulo={venda.status === 'paga' ? 'Pago' : venda.status === 'pendente' ? 'Mostre para pagar' : 'Venda encerrada'} fechar={fechar}>
      <Etiqueta>
        <p className="apoio">{venda.comprador}</p>
        <h2>{venda.presente}</h2>
        <p className="valor">{reais(venda.valor)}</p>
        {venda.status === 'pendente' && (
          <>
            <QRCodeSVG className="qr" value={`${location.origin}/pagar/${venda.id}?c=${venda.codigo}`} size={260} marginSize={4} />
            <p className="apoio">ou digite o código</p>
            <strong className="codigo">{venda.codigo}</strong>
          </>
        )}
        {venda.status === 'paga' && <p className="selo">Pagamento confirmado</p>}
      </Etiqueta>
      {venda.status === 'pendente' && (
        <>
          <Botao tipo="suave" ocupado={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Debitar direto', texto: resumo, botao: 'Debitar' })) await acao(() => admin.debitar(venda.id))
          }}>Debitar direto</Botao>
          <Botao tipo="perigo" disabled={ocupado} onClick={async () => {
            if (await confirmar({ titulo: 'Cancelar venda', texto: resumo, botao: 'Cancelar venda', perigo: true }) && (await acao(() => admin.cancelar(venda.id)))) fechar()
          }}>Cancelar venda</Botao>
        </>
      )}
      {venda.status !== 'pendente' && <Botao onClick={fechar}>Próxima venda</Botao>}
    </Folha>
  )
}
