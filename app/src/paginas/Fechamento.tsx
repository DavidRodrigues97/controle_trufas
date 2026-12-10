import { useEffect, useState } from 'react';
import { useApp, useCarregar } from '../lib/contexto';
import { hoje, mesBR, moeda, parseValor } from '../lib/format';
import { sugerirDistribuicao, valorADistribuir } from '../lib/distribuicao';
import { ok, supabase } from '../lib/supabase';
import type { ResumoMes, SaldoConta, SaldoSocio } from '../lib/tipos';
import { Erro, SeletorMes, Valor, mesAtual, useAcao } from '../ui';

export default function Fechamento() {
  const { contas, perfil } = useApp();
  const [mes, setMes] = useState(mesAtual());
  const [valorDist, setValorDist] = useState('');
  const [seguranca, setSeguranca] = useState('');
  const [modo, setModo] = useState<'igualar' | 'percentual'>('percentual');
  const [contaSaida, setContaSaida] = useState(String(contas.find((c) => c.tipo === 'banco')?.id ?? ''));
  const [ajustes, setAjustes] = useState<Record<number, string>>({});
  const [feito, setFeito] = useState<string | null>(null);
  const { ocupado, erro, rodar } = useAcao();

  const { dados, erro: erroCarga, recarregar } = useCarregar(async () => {
    const [m, c, s, nc, ja, cfg] = await Promise.all([
      supabase.from('v_resumo_mensal').select('*').order('mes', { ascending: false }),
      supabase.from('v_saldo_contas').select('*'),
      supabase.from('v_saldo_socios').select('*').order('id'),
      supabase.from('pendencias').select('id', { count: 'exact', head: true }).eq('status', 'aberta'),
      supabase.from('distribuicoes').select('valor').eq('fechamento', mes),
      supabase.from('config').select('valor').eq('chave', 'reserva_percentual').maybeSingle(),
    ]);
    return {
      meses: ok(m) as ResumoMes[], contas: ok(c) as SaldoConta[], socios: ok(s) as SaldoSocio[],
      naoConferidos: nc.count ?? 0, jaDistribuido: (ok(ja) as { valor: number }[]).reduce((t, x) => t + +x.valor, 0),
      pctSeguranca: cfg.data ? parseValor(cfg.data.valor) : 15,
    };
  }, [mes]);

  const doMes = dados?.meses.find((x) => x.mes.slice(0, 7) === mes);
  const caixa = dados?.contas.filter((c) => c.tipo !== 'socio').reduce((s, c) => s + +c.saldo, 0) ?? 0;
  const lucroMes = +(doMes?.recebidos ?? 0) - +(doMes?.gastos ?? 0);
  const pct = seguranca === '' ? (dados?.pctSeguranca ?? 15) : parseValor(seguranca);
  const sugerido = valorADistribuir(lucroMes, pct, caixa) - (dados?.jaDistribuido ?? 0);
  const virgula = (n: number) => Math.max(0, n).toFixed(2).replace('.', ',');

  // valor a distribuir acompanha o mês, o lucro e o % de segurança (até a pessoa digitar outro)
  useEffect(() => { if (dados) { setValorDist(virgula(sugerido)); setAjustes({}); } }, [dados, pct]); // eslint-disable-line react-hooks/exhaustive-deps

  async function salvarSeguranca() {
    await rodar(async () => {
      ok(await supabase.from('config').upsert({ chave: 'reserva_percentual', valor: String(pct) }));
      setSeguranca('');
      recarregar();
    });
  }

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
        <div className="kpi"><small>Lucro do mês</small><b><Valor v={lucroMes} sinal /></b></div>
        <div className="kpi"><small>% gastos × recebidos</small><b>{doMes && +doMes.recebidos ? ((+doMes.gastos / +doMes.recebidos) * 100).toFixed(1) + '%' : '—'}</b></div>
        <div className="kpi"><small>Em caixa agora</small><b><Valor v={caixa} /></b></div>
        <div className="kpi"><small>Já distribuído (este fechamento)</small><b><Valor v={dados?.jaDistribuido ?? 0} /></b></div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3 style={{ marginTop: 0 }}>Distribuição</h3>
        <p className="suave" style={{ marginTop: 0, fontSize: '.85rem' }}>
          Regra: lucro do mês ({moeda(lucroMes)}) menos {String(pct).replace('.', ',')}% de segurança
          {' '}= {moeda(Math.max(0, lucroMes * (1 - pct / 100)))}
          {lucroMes * (1 - pct / 100) > caixa && <> — limitado ao que há em caixa ({moeda(caixa)})</>}
          {(dados?.jaDistribuido ?? 0) > 0 && <>, menos {moeda(dados!.jaDistribuido)} já distribuídos neste fechamento</>}.
        </p>
        <div className="linha2">
          <div><label>% de segurança (fica no caixa)</label><input inputMode="decimal" value={seguranca} placeholder={String(dados?.pctSeguranca ?? 15).replace('.', ',')}
            onChange={(e) => setSeguranca(e.target.value)} />
            {perfil?.admin && seguranca !== '' && pct !== dados?.pctSeguranca && (
              <button className="sec" style={{ marginTop: 6 }} disabled={ocupado} onClick={salvarSeguranca}>Salvar {String(pct).replace('.', ',')}% como padrão</button>)}
          </div>
          <div><label>Valor a distribuir</label><input inputMode="decimal" value={valorDist} onChange={(e) => { setValorDist(e.target.value); setAjustes({}); }} /></div>
        </div>
        <div className="abas" style={{ marginTop: 12 }}>
          <button className={modo === 'percentual' ? 'on' : ''} onClick={() => { setModo('percentual'); setAjustes({}); }}>Dividir igual</button>
          <button className={modo === 'igualar' ? 'on' : ''} onClick={() => { setModo('igualar'); setAjustes({}); }}>Compensar diferenças</button>
        </div>
        <p className="suave" style={{ marginTop: 0, fontSize: '.85rem' }}>
          {modo === 'igualar' ? 'Quem recebeu menos até hoje recebe mais, para todos ficarem com a mesma parte do total.' : 'Cada sócio recebe a sua parte (percentual) do valor deste mês.'}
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
