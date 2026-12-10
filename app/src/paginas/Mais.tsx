import { Link } from 'react-router-dom';
import { useApp } from '../lib/contexto';
import { supabase } from '../lib/supabase';

const itens = [
  ['/lancamentos', '📒', 'Lançamentos', 'Recebimentos, gastos, transferências e distribuições'],
  ['/pendencias', '⚠️', 'Pendências', 'Lançamentos do app que não apareceram no banco'],
  ['/extratos', '🏦', 'Extratos do banco', 'Importados sozinhos do e-mail; histórico e saldo'],
  ['/fechamento', '📊', 'Fechamento do mês', 'Resumo mensal e distribuição entre os sócios'],
  ['/config', '⚙️', 'Configurações', 'Sócios, contas, usuários e seu perfil'],
] as const;

export default function Mais() {
  const { perfil } = useApp();
  return (
    <>
      <h1>Mais</h1>
      <div className="card">
        <ul className="lista">
          {itens.map(([to, ic, t, d]) => (
            <li key={to}><Link className="linha" to={to}>
              <span style={{ fontSize: '1.5rem' }}>{ic}</span>
              <span className="cresce"><b>{t}</b><small>{d}</small></span><span>›</span>
            </Link></li>
          ))}
        </ul>
      </div>
      <p className="suave">Conectado como {perfil?.nome} ({perfil?.email})</p>
      <button className="sec" onClick={() => supabase.auth.signOut()}>Sair</button>
    </>
  );
}
