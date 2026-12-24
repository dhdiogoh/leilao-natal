import { useCallback, useEffect, useState } from 'react'
import { api, type Estado } from '../lib/api'
import { gravarCache, lerCache, meuToken, navegadorEmbutido } from '../lib/sessao'
import { ir } from '../lib/rota'
import { useAoVivo } from '../lib/useAoVivo'
import { Botao, Etiqueta, Saldo } from '../ui/ui'
import { Entrar, Recuperar, SemSessao, AvisoNavegador } from './Entrada'
import { Conferir, Leitor } from './Pagar'

export function ParticipanteApp({ caminho }: { caminho: string }) {
  const buscar = useCallback(() => api.estado(meuToken()), [])
  const { dados, erro, atualizar } = useAoVivo<Estado>(buscar, 10000, 300)
  const [ignorarAviso, setIgnorarAviso] = useState(false)
  const [abrirCamera, setAbrirCamera] = useState(false)
  const [tela, setTela] = useState<'entrar' | 'recuperar' | null>(null)

  const cache = lerCache()
  const eu = dados ? (dados.encontrado ? dados : null) : cache

  // Só o banco dizendo que a conta não existe apaga o cache. Erro de internet nunca apaga.
  useEffect(() => {
    if (dados?.encontrado) gravarCache({ nome: dados.nome, saldo: dados.saldo })
    else if (dados) gravarCache(null)
  }, [dados])

  const [, acao, ref] = caminho.split('/')
  const offline = erro !== null

  if (!eu && !dados) {
    return (
      <main className="tela escura centro">
        <span className="girando grande" aria-label="Carregando" />
        {offline && <p>Sem internet. Tentando de novo.</p>}
      </main>
    )
  }

  if (!eu) {
    const aberta = dados!.entrada_aberta
    const entrou = async () => {
      await atualizar()
      setTela(null)
    }
    if (acao === 'recuperar' || tela === 'recuperar') {
      return <Recuperar codigoInicial={acao === 'recuperar' ? ref : ''} aoEntrar={async () => { await entrou(); ir('/', true) }}
        voltar={() => { setTela(null); if (acao === 'recuperar') ir('/', true) }} />
    }
    if (navegadorEmbutido() && !ignorarAviso) return <AvisoNavegador continuar={() => setIgnorarAviso(true)} />
    if (acao === 'pagar' && tela !== 'entrar') {
      return <SemSessao novo={() => setTela('entrar')} recuperar={() => setTela('recuperar')} />
    }
    return <Entrar aberta={aberta} aoEntrar={entrou} recuperar={() => setTela('recuperar')} />
  }

  const reconectando = offline && <p className="reconectando" role="status">Reconectando</p>

  if (acao === 'pagar') {
    return (
      <>
        {reconectando}
        {ref ? <Conferir key={ref} referencia={ref} aoMudar={atualizar} /> : <Leitor ligarCamera={abrirCamera} />}
      </>
    )
  }

  return (
    <main className="tela escura">
      {reconectando}
      <div className="meio">
        <Etiqueta>
          <p className="apoio">{eu.nome}</p>
          <Saldo valor={eu.saldo} />
          <p className="apoio">seu saldo</p>
        </Etiqueta>
      </div>
      <div className="rodape">
        <Botao onClick={() => { setAbrirCamera(true); ir('/pagar') }}>Pagar</Botao>
      </div>
    </main>
  )
}
