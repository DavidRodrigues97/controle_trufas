import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCarregar } from '../lib/contexto';
import { dataBR, normNome } from '../lib/format';
import { ok, supabase } from '../lib/supabase';
import type { SaldoCliente } from '../lib/tipos';
import { FormVenda } from '../Formularios';
import { Erro, Valor } from '../ui';

export default function Clientes() {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<'devendo' | 'todos'>('devendo');
  const [nova, setNova] = useState(false);
  const { dados, erro, recarregar } = useCarregar(async () =>
    ok(await supabase.from('v_saldo_clientes').select('*').order('nome')) as SaldoCliente[]);

  const b = normNome(busca);
  const lista = (dados ?? [])
    .filter((c) => (filtro === 'todos' ? c.ativo : Number(c.saldo_devedor) > 0))
    .filter((c) => !b || normNome(`${c.nome} ${c.apelido ?? ''}`).includes(b))
    .sort((x, y) => (filtro === 'devendo' ? Number(y.saldo_devedor) - Number(x.saldo_devedor) : x.nome.localeCompare(y.nome)));
  const total = lista.reduce((s, c) => s + Math.max(0, Number(c.saldo_devedor)), 0);

  return (
    <>
      <h1>Fiado</h1>
      <Erro msg={erro} />
      <input placeholder="🔎 Buscar cliente" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ marginBottom: 10 }} />
      <div className="abas">
        <button className={filtro === 'devendo' ? 'on' : ''} onClick={() => setFiltro('devendo')}>Devendo</button>
        <button className={filtro === 'todos' ? 'on' : ''} onClick={() => setFiltro('todos')}>Todos os clientes</button>
      </div>
      {filtro === 'devendo' && <p className="suave">Total a receber: <b className="neg"><Valor v={total} /></b></p>}
      <div className="card">
        {dados && !lista.length && <p className="suave">Nenhum cliente encontrado.</p>}
        <ul className="lista">
          {lista.map((c) => (
            <li key={c.id}><Link className="linha" to={`/clientes/${c.id}`}>
              <span className="cresce"><b>{c.apelido || c.nome}</b>
                <small>{c.apelido ? c.nome + ' · ' : ''}{c.ultima_movimentacao ? 'últ. mov. ' + dataBR(c.ultima_movimentacao) : 'sem movimento'}</small></span>
              <span className={`valor ${Number(c.saldo_devedor) > 0 ? 'neg' : Number(c.saldo_devedor) < 0 ? 'pos' : 'suave'}`}>
                <Valor v={Number(c.saldo_devedor)} /></span>
            </Link></li>
          ))}
        </ul>
      </div>
      <button className="fab" onClick={() => setNova(true)} aria-label="Nova venda">＋</button>
      {nova && <FormVenda aoFechar={() => setNova(false)} aoSalvar={recarregar} />}
    </>
  );
}
