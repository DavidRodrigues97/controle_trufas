import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './lib/contexto';
import { configurado, supabase } from './lib/supabase';
import Login from './paginas/Login';
import Inicio from './paginas/Inicio';
import Clientes from './paginas/Clientes';
import ClienteDetalhe from './paginas/ClienteDetalhe';
import Lancamentos from './paginas/Lancamentos';
import Comprovante from './paginas/Comprovante';
import Extratos from './paginas/Extratos';
import Pendencias from './paginas/Pendencias';
import Fechamento from './paginas/Fechamento';
import Chat, { useNaoLidas } from './paginas/Chat';
import Config from './paginas/Config';
import Mais from './paginas/Mais';

function Navegacao() {
  const naoLidas = useNaoLidas();
  return (
    <nav className="baixo">
      <NavLink to="/" end><span>🏠</span>Início</NavLink>
      <NavLink to="/clientes"><span>👥</span>Fiado</NavLink>
      <NavLink to="/comprovante"><span>📸</span>Comprovante</NavLink>
      <NavLink to="/chat"><span>💬</span>Chat{naoLidas > 0 && <i className="badge">{naoLidas}</i>}</NavLink>
      <NavLink to="/mais"><span>☰</span>Mais</NavLink>
    </nav>
  );
}

function Conteudo() {
  const { sessao, carregando, perfil } = useApp();
  if (!configurado) {
    return (
      <div className="centro"><div className="login card">
        <div className="logo">🍫</div>
        <h1>Configuração pendente</h1>
        <p>Crie o arquivo <code>.env</code> com <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (veja o README).</p>
      </div></div>
    );
  }
  if (carregando) return <div className="centro">Carregando…</div>;
  if (!sessao) return <Login />;
  if (!perfil?.aprovado) {
    return (
      <div className="centro"><div className="login card">
        <div className="logo">⏳</div>
        <h1>Aguardando aprovação</h1>
        <p>Sua conta foi criada. Peça para o administrador aprovar seu acesso em <b>Mais → Configurações</b>.</p>
        <button className="sec" onClick={() => location.reload()}>Já fui aprovado</button>{' '}
        <button className="link" onClick={() => supabase.auth.signOut()}>Sair</button>
      </div></div>
    );
  }
  return (
    <>
      <div className="app">
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/clientes" element={<Clientes />} />
          <Route path="/clientes/:id" element={<ClienteDetalhe />} />
          <Route path="/lancamentos" element={<Lancamentos />} />
          <Route path="/comprovante" element={<Comprovante />} />
          <Route path="/extratos" element={<Extratos />} />
          <Route path="/pendencias" element={<Pendencias />} />
          <Route path="/conferencia" element={<Navigate to="/extratos" />} />
          <Route path="/fechamento" element={<Fechamento />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/config" element={<Config />} />
          <Route path="/mais" element={<Mais />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </div>
      <Navegacao />
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Conteudo />
      </AppProvider>
    </BrowserRouter>
  );
}
