import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { AdminApp } from './admin/AdminApp'
import { ParticipanteApp } from './participante/ParticipanteApp'
import { configurado } from './lib/supabase'
import { useCaminho } from './lib/rota'
import { Botao } from './ui/ui'
import './estilos.css'

class Protecao extends Component<{ children: ReactNode }, { quebrou: boolean }> {
  state = { quebrou: false }
  static getDerivedStateFromError() {
    return { quebrou: true }
  }
  render() {
    if (!this.state.quebrou) return this.props.children
    return (
      <main className="tela escura centro">
        <h1>Algo travou</h1>
        <p>Seu saldo está salvo. É só recarregar.</p>
        <Botao onClick={() => location.reload()}>Recarregar</Botao>
      </main>
    )
  }
}

function App() {
  const caminho = useCaminho()
  if (!configurado) {
    return (
      <main className="tela escura centro">
        <h1>Falta configurar</h1>
        <p>O app ainda não está ligado ao banco de dados.</p>
      </main>
    )
  }
  return caminho.startsWith('/admin') ? <AdminApp /> : <ParticipanteApp caminho={caminho} />
}

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <Protecao>
      <App />
    </Protecao>
  </StrictMode>,
)
