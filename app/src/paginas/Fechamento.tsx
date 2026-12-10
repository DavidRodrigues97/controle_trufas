import { useEffect, useState } from 'react';
import { useApp, useCarregar } from '../lib/contexto';
import { hoje, mesBR, moeda, parseValor } from '../lib/format';
import { sugerirDistribuicao } from '../lib/distribuicao';
import { ok, supabase } from '../lib/supabase';
import type { ResumoMes, SaldoConta, SaldoSocio } from '../lib/tipos';
import { Erro, SeletorMes, Valor, mesAtual, useAcao } from '../ui';

export default function Fechamento() {
  const { contas } = useApp();
  const [mes, setMes] = useState(mesAtual());
  const [valorDist, setValorDist] = useState('');
  const [reserva, setReserva] = useState('');
  const [modo, setModo] = useState<'igualar' | 'percentual'>('igualar');
  const [contaSaida, setContaSaida] = useState(String(contas.find((c) => c.tipo === 'banco')?.id ?? ''));
  const [ajustes, setAjustes] = useState<Record<number, string>>({});
  const [feito, setFeito] = useState<string | null>(null);
  const { ocupado, erro, rodar } = useAcao();

  const { dados, erro: erroCarga, recarregar } = useCarregar(async () => {
    const [m, c, s, nc, ja] = await Promise.all([
      supabase.from('v_resumo_mensal').select('*').order('mes', { ascending: false }),
      supabase.from('v_saldo_contas').select('*'),
      supabase.from('v_saldo_socios').select('*').order('id'),
      supabase.from('pendencias').select('id', { count: 'exact', head: true }).eq('status', 'aberta'),
      supabase.from('distribuicoes').select('valor').eq('fechamento', mes),
    ]);
    return {
      meses: ok(m) as ResumoMes[], contas: ok(c) as SaldoConta[], socios: ok(s) as SaldoSocio[],
      naoConferidos: nc.count ?? 0, jaDistribuido: (ok(ja) as { valor: number }[]).reduce((t, x) => t + +x.valor, 0),
    };
  }, [mes]);

  const doMes = dados?.meses.find((x) => x.mes.slice(0, 7) === mes);
  const caixa = dados?.contas.filter((c) => c.tipo !== 'socio').reduce((s, c) => s + +c.saldo, 0) ?? 0;
  const disponivel = Math.max(0, caixa - parseValor(reserva));

  useEffect(() => { if (dados && !valorDist) setValorDist(disponivel.toFixed(2).replace('.', ',')); }, [dados]); // eslint-disable-line react-hooks/exhaustive-deps

  const sugestao = dados ? sugerirDistribuicao(dados.socios.map((s) => ({ ...s, percentual: +s.percentual, total_recebido: +s.total_recebido })), parseValor(valorDist), modo) : [];
  const final = sugestao.map((s) => ({ ...s, valor: ajustes[s.socio_id] != null ? parseValor(ajustes[s.socio_id]) : s.valor }));
  const somaFinal = final.reduce((s, x) => s + x.valor, 0);

  async function registrar() {
    if (!confirm(`Registrar a distribuição de ${moeda(somaFinal)} saindo de ${contas.find((c) => c.id === +contaSaida)?.nome}?`)) return;
    await rodar(async () => {
      const linhas = final.filter((f) => f.valor > 0).map((f) => ({
        data: hoje(), socio_id: f.socio_id, valor: f.valor, conta_id: +contaSaida, fechamento: mes, obs: `Distribuição ${mesBR(mes + '-01')}`,
      }));
      ok(await supabase.from('distribuicoes').insert(linhas));
      setFeito(`Distribuição registrada: ${moeda(somaFinal)}. Faça os PIX para cada sócio e confira no próximo extrato.`);
      setAjustes({});
      setValorDist('');
      recarregar();
    });
  }

  return (
    <>
      <h1>Fechamento do mês</h1>
      <SeletorMes mes={mes} setMes={setMes} />
      <div style={{ height: 12 }} />
      <Erro msg={erro || erroCarga} />
      {feito && <div className="ok-box">{feito}</div>}
      {dados && dados.naoConferidos > 0 && <div className="aviso">⚠️ Há {dados.naoConferidos} pendência(s) com o extrato do banco. Resolva antes de distribuir: <a href="/pendencias">ver pendências</a>.</div>}

      <div className="grade">
        <div className="kpi"><small>Recebido no mês</small><b><Valor v={+(doMes?.recebidos ?? 0)} /></b></div>
        <div className="kpi"><small>Gastos no mês</small><b><Valor v={+(doMes?.gastos ?? 0)} /></b></div>
        <div className="kpi"><small>Lucro do mês</small><b><Valor v={+(doMes?.recebidos ?? 0) - +(doMes?.gastos ?? 0)} sinal /></b></div>
        <div className="kpi"><small>% gastos × recebidos</small><b>{doMes && +doMes.recebidos ? ((+doMes.gastos / +doMes.recebidos) * 100).toFixed(1) + '%' : '—'}</b></div>
        <div className="kpi"><small>Em caixa agora</small><b><Valor v={caixa} /></b></div>
        <div className="kpi"><small>Já distribuído (este fechamento)</small><b><Valor v={dados?.jaDistribuido ?? 0} /></b></div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3 style={{ marginTop: 0 }}>Distribuição</h3>
        <div className="linha2">
          <div><label>Deixar de reserva no caixa</label><input inputMode="decimal" value={reserva} placeholder="0,00"
            onChange={(e) => { setReserva(e.target.value); setValorDist(Math.max(0, caixa - parseValor(e.target.value)).toFixed(2).replace('.', ',')); }} /></div>
          <div><label>Valor a distribuir</label><input inputMode="decimal" value={valorDist} onChange={(e) => { setValorDist(e.target.value); setAjustes({}); }} /></div>
        </div>
        <div className="abas" style={{ marginTop: 12 }}>
          <button className={modo === 'igualar' ? 'on' : ''} onClick={() => { setModo('igualar'); setAjustes({}); }}>Igualar sócios (como na planilha)</button>
          <button className={modo === 'percentual' ? 'on' : ''} onClick={() => { setModo('percentual'); setAjustes({}); }}>Só pelo percentual</button>
        </div>
        <p className="suave" style={{ marginTop: 0, fontSize: '.85rem' }}>
          {modo === 'igualar' ? 'Quem recebeu menos até hoje (ou pagou gastos do bolso) recebe mais, para todos ficarem com a mesma parte do total.' : 'Divide o valor apenas pelo percentual de cada sócio.'}
        </p>
        <div className="rolagem"><table>
          <thead><tr><th>Sócio</th><th className="num">Já recebeu</th><th className="num">Recebe agora</th><th className="num">Fica com</th></tr></thead>
          <tbody>
            {final.map((f) => { const s = dados!.socios.find((x) => x.id === f.socio_id)!; return (
              <tr key={f.socio_id}>
                <td>{f.nome}</td>
                <td className="num">{moeda(+s.total_recebido)}</td>
                <td className="num"><input inputMode="decimal" style={{ width: 100, textAlign: 'right', padding: '6px 8px' }}
                  value={ajustes[f.socio_id] ?? f.valor.toFixed(2).replace('.', ',')} onChange={(e) => setAjustes({ ...ajustes, [f.socio_id]: e.target.value })} /></td>
                <td className="num">{moeda(+s.total_recebido + f.valor)}</td>
              </tr>); })}
            <tr><td><b>Total</b></td><td></td><td className="num"><b>{moeda(somaFinal)}</b></td><td></td></tr>
          </tbody>
        </table></div>
        <label>Sai da conta</label>
        <select value={contaSaida} onChange={(e) => setContaSaida(e.target.value)}>
          {contas.filter((c) => c.tipo !== 'socio').map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        <button style={{ width: '100%', marginTop: 14 }} disabled={ocupado || somaFinal <= 0} onClick={registrar}>Registrar distribuição</button>
      </div>

      <div className="card rolagem">
        <h3 style={{ marginTop: 0 }}>Histórico mensal</h3>
        <table>
          <thead><tr><th>Mês</th><th className="num">Recebidos</th><th className="num">Gastos</th><th className="num">Lucro</th><th className="num">Distribuído</th></tr></thead>
          <tbody>
            {dados?.meses.map((m) => (
              <tr key={m.mes}><td>{mesBR(m.mes)}</td><td className="num">{moeda(+m.recebidos)}</td><td className="num">{moeda(+m.gastos)}</td>
                <td className="num"><Valor v={+m.recebidos - +m.gastos} sinal /></td><td className="num">{moeda(+m.distribuido)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
