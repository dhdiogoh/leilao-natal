import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { admin } from '../lib/api'
import { gestor } from '../lib/supabase'
import { Botao, Campo, reais } from '../ui/ui'
import type { Ferramentas } from './AdminApp'

export function Ajustes({ painel, ocupado, acao, confirmar }: Ferramentas) {
  const { entrada_aberta, valor_inicial } = painel.config
  const [valor, setValor] = useState(String(valor_inicial))
  const [zerar, setZerar] = useState('')
  const [copiado, setCopiado] = useState(false)
  const travado = painel.vendas.length > 0

  return (
    <>
      <section className="cartao centro">
        <h2>Convite</h2>
        <QRCodeSVG className="qr" value={location.origin} size={220} marginSize={4} />
        <p className="link">{location.origin}</p>
        <Botao tipo="suave" onClick={() => navigator.clipboard?.writeText(location.origin).then(() => setCopiado(true)).catch(() => {})}>
          {copiado ? 'Link copiado' : 'Copiar link'}
        </Botao>
      </section>

      <section className="cartao">
        <h2>Entrada de novos participantes</h2>
        <p className="apoio">{entrada_aberta ? 'Aberta. Quem tiver o link pode entrar.' : 'Fechada. Ninguém novo entra.'}</p>
        <Botao tipo="suave" ocupado={ocupado} onClick={() => acao(() => admin.entrada(!entrada_aberta))}>
          {entrada_aberta ? 'Fechar entrada' : 'Abrir entrada'}
        </Botao>
      </section>

      <section className="cartao">
        <h2>Valor inicial</h2>
        {travado ? (
          <p className="apoio">{reais(valor_inicial)}. Não muda depois da primeira venda.</p>
        ) : (
          <>
            <Campo rotulo="Quanto cada um recebe" value={valor} inputMode="numeric" onChange={(e) => setValor(e.target.value.replace(/\D/g, '').slice(0, 6))} />
            <Botao tipo="suave" ocupado={ocupado} disabled={!Number(valor) || Number(valor) === valor_inicial}
              onClick={() => acao(() => admin.valorInicial(Number(valor)))}>Salvar valor</Botao>
          </>
        )}
      </section>

      <section className="cartao">
        <h2>Zerar tudo</h2>
        <p className="apoio">Use depois do ensaio. Apaga participantes e vendas. Todos entram de novo.</p>
        <Campo rotulo="Digite ZERAR" value={zerar} autoCapitalize="characters" autoComplete="off" onChange={(e) => setZerar(e.target.value.toUpperCase())} />
        <Botao tipo="perigo" disabled={zerar !== 'ZERAR' || ocupado} onClick={async () => {
          if (await confirmar({ titulo: 'Zerar tudo', texto: `Apagar ${painel.participantes.length} participantes e ${painel.vendas.length} vendas? Não tem volta.`, botao: 'Apagar tudo', perigo: true })) {
            if (await acao(() => admin.zerar(zerar))) setZerar('')
          }
        }}>Zerar tudo</Botao>
      </section>

      <Botao tipo="texto" onClick={() => gestor.auth.signOut({ scope: 'local' })}>Sair</Botao>
    </>
  )
}
