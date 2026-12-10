import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp, useCarregar } from '../lib/contexto';
import { mesBR } from '../lib/format';
import { ok, supabase } from '../lib/supabase';
import type { ResumoMes, SaldoCliente, SaldoConta, SaldoSocio } from '../lib/tipos';
import { FormGasto, FormRecebimento, FormVenda } from '../Formularios';
import { Erro, Valor } from '../ui';

export default function Inicio() {
  const { perfil } = useApp();
  const [form, setForm] = useState<null | 'venda' | 'receb' | 'gasto'>(null);
  const { dados, erro, recarregar } = useCarregar(async () => {
    const [c, s, cl, m, pend] = await Promise.all([
      supabase.from('v_saldo_contas').select('*'),
      supabase.from('v_saldo_socios').select('*').order('id'),
      supabase.from('v_saldo_clientes').select('*').gt('saldo_devedor', 0).order('saldo_devedor', { ascending: false }),
      supabase.from('v_resumo_mensal').select('*').order('mes', { ascending: false }).limit(6),
      supabase.from('pendencias').select('id', { count: 'exact', head: true }).eq('status', 'aberta'),
    ]);
    return {
      contas: ok(c) as SaldoConta[], socios: ok(s) as SaldoSocio[], devedores: ok(cl) as SaldoCliente[],
      meses: ok(m) as ResumoMes[], pendencias: pend.count ?? 0,
    };
  });

  const caixa = dados?.contas.filter((c) => c.tipo !== 'socio') ?? [];
  const totalCaixa = caixa.reduce((s, c) => s + Number(c.saldo), 0);
  const aReceber = dados?.devedores.reduce((s, c) => s + Number(c.saldo_devedor), 0) ?? 0;
  const mes = dados?.meses[0];

  return (
    <>
      <h1>Olá, {perfil?.nome?.split(' ')[0]} 🍫</h1>
      <Erro msg={erro} />
      <div className="grade">
        <div className="kpi"><small>Em caixa (total)</small><b>{dados ? <Valor v={totalCaixa} /> : '…'}</b></div>
        <div className="kpi"><small>A receber (fiado)</small><b className="neg">{dados ? <Valor v={aReceber} /> : '…'}</b></div>
        {caixa.map((c) => <div key={c.id} className="kpi"><small>{c.nome}</small><b><Valor v={Number(c.saldo)} /></b></div>)}
      </div>

      {(dados?.pendencias ?? 0) > 0 && (
        <Link to="/pendencias" className="aviso" style={{ display: 'block', marginTop: 12, textDecoration: 'none', color: 'inherit' }}>
          ⚠️ <b>{dados!.pendencias} lançamento(s)</b> do app não apareceram no extrato do banco. Toque para revisar.
        </Link>
      )}

      <div className="acoes" style={{ margin: '14px 0' }}>
        <button onClick={() => setForm('venda')}>＋ Venda fiado</button>
        <button onClick={() => setForm('receb')}>＋ Recebimento</button>
        <Link className="btn sec" to="/comprovante">📸 Enviar comprovante</Link>
        <button className="sec" onClick={() => setForm('gasto')}>＋ Gasto</button>
      </div>

      {mes && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Mês de {mesBR(mes.mes)}</h3>
          <div className="grade">
            <div><small className="suave">Recebido</small><br /><Valor v={Number(mes.recebidos)} /></div>
            <div><small className="suave">Gastos</small><br /><Valor v={Number(mes.gastos)} /></div>
            <div><small className="suave">Resultado</small><br /><Valor v={Number(mes.recebidos) - Number(mes.gastos)} sinal /></div>
            {Number(mes.vendido) > 0 && <div><small className="suave">Vendido fiado</small><br /><Valor v={Number(mes.vendido)} /></div>}
          </div>
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Quem está devendo</h3>
        {dados && !dados.devedores.length && <p className="suave">Ninguém devendo. 🎉</p>}
        <ul className="lista">
          {dados?.devedores.slice(0, 8).map((c) => (
            <li key={c.id}><Link className="linha" to={`/clientes/${c.id}`}>
              <span className="cresce"><b>{c.apelido || c.nome}</b></span><span className="valor neg"><Valor v={Number(c.saldo_devedor)} /></span>
            </Link></li>
          ))}
        </ul>
        {(dados?.devedores.length ?? 0) > 8 && <Link to="/clientes">Ver todos</Link>}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Sócios — total já recebido</h3>
        <ul className="lista">
          {dados?.socios.map((s) => (
            <li key={s.id}><span className="cresce"><b>{s.nome}</b>{Number(s.aportes) > 0 && <small>inclui {Number(s.aportes).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} pagos do bolso</small>}</span>
              <Valor v={Number(s.total_recebido)} /></li>
          ))}
        </ul>
        <Link to="/fechamento">Fechamento e distribuição ›</Link>
      </div>

      {form === 'venda' && <FormVenda aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
      {form === 'receb' && <FormRecebimento aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
      {form === 'gasto' && <FormGasto aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
    </>
  );
}
