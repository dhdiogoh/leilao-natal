import { admin, type Status } from '../lib/api'
import { Botao, reais } from '../ui/ui'
import type { Ferramentas } from './AdminApp'

const rotulos: Record<Status, string> = { pendente: 'Aguardando', paga: 'Paga', cancelada: 'Cancelada', desfeita: 'Desfeita' }

export function Historico({ painel, ocupado, acao, confirmar }: Ferramentas) {
  const total = painel.vendas.filter((v) => v.status === 'paga').reduce((s, v) => s + v.valor, 0)
  return (
    <>
      <p className="apoio">Total pago: {reais(total)}</p>
      <ul className="lista">
        {painel.vendas.map((v) => (
          <li key={v.id} className="venda">
            <div>
              <span>
                {v.presente}
                <small>
                  {v.comprador}, {new Date(v.criada_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  {v.direto && v.status === 'paga' ? ', direto' : ''}
                </small>
              </span>
              <b className={v.status === 'paga' || v.status === 'pendente' ? '' : 'riscado'}>{reais(v.valor)}</b>
            </div>
            <div>
              <span className={`estado ${v.status}`}>{rotulos[v.status]}</span>
              {v.status === 'paga' && (
                <Botao tipo="texto" disabled={ocupado} onClick={async () => {
                  if (await confirmar({ titulo: 'Desfazer venda', texto: `Devolver ${reais(v.valor)} para ${v.comprador} (${v.presente})?`, botao: 'Desfazer', perigo: true })) {
                    await acao(() => admin.desfazer(v.id))
                  }
                }}>Desfazer</Botao>
              )}
            </div>
          </li>
        ))}
        {!painel.vendas.length && <li className="vazio">Nenhuma venda ainda.</li>}
      </ul>
    </>
  )
}
