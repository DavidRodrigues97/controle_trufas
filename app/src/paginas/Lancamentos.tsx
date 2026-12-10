import { useState } from 'react';
import { useApp, useCarregar } from '../lib/contexto';
import { dataBR, moeda } from '../lib/format';
import { ok, supabase, urlArquivo } from '../lib/supabase';
import type { Distribuicao, Gasto, Recebimento, Transferencia, Venda } from '../lib/tipos';
import { FormDistribuicao, FormGasto, FormRecebimento, FormTransferencia, FormVenda } from '../Formularios';
import { Erro, SeletorMes, Valor, intervaloMes, mesAtual } from '../ui';

type Aba = 'recebimentos' | 'gastos' | 'vendas' | 'transferencias' | 'distribuicoes';
const ABAS: [Aba, string][] = [['recebimentos', 'Recebidos'], ['gastos', 'Gastos'], ['vendas', 'Vendas'], ['transferencias', 'Transferências'], ['distribuicoes', 'Distribuições']];

export default function Lancamentos() {
  const { nomeConta, nomeSocio, nomeCliente } = useApp();
  const [aba, setAba] = useState<Aba>('recebimentos');
  const [mes, setMes] = useState(mesAtual());
  const [editar, setEditar] = useState<{ r?: object } | null>(null);
  const { dados, erro, recarregar } = useCarregar(async () => {
    const [ini, fim] = intervaloMes(mes);
    return ok(await supabase.from(aba).select('*').gte('data', ini).lt('data', fim).order('data', { ascending: false }).order('id', { ascending: false })) as Record<string, unknown>[];
  }, [aba, mes]);

  const total = (dados ?? []).reduce((s, r) => s + Number(r.valor ?? r.total ?? 0), 0);

  async function verComprovante(id: number) {
    const c = ok(await supabase.from('comprovantes').select('arquivo_path').eq('id', id).single()) as { arquivo_path: string };
    const u = await urlArquivo(c.arquivo_path);
    if (u) window.open(u, '_blank');
  }
  async function apagar(id: number) {
    if (!confirm('Apagar este lançamento?')) return;
    ok(await supabase.from(aba).delete().eq('id', id));
    recarregar();
  }

  function linha(r: Record<string, unknown>) {
    const id = r.id as number;
    let titulo = '', sub = '', valor = 0;
    switch (aba) {
      case 'recebimentos': { const x = r as unknown as Recebimento; titulo = nomeCliente(x.cliente_id) || x.nome_pagador || '—'; sub = `${x.forma.toUpperCase()} · ${nomeConta(x.conta_id)}${x.obs ? ' · ' + x.obs : ''}`; valor = x.valor; break; }
      case 'gastos': { const x = r as unknown as Gasto; titulo = x.local; sub = `${x.descricao ?? ''} · ${nomeConta(x.conta_id)}${x.desconto ? ` · desc. ${moeda(x.desconto)}` : ''}`; valor = x.total; break; }
      case 'vendas': { const x = r as unknown as Venda; titulo = nomeCliente(x.cliente_id); sub = `${x.quantidade ? x.quantidade + ' un · ' : ''}${x.descricao ?? ''}${x.socio_id ? ' · ' + nomeSocio(x.socio_id) : ''}`; valor = x.valor; break; }
      case 'transferencias': { const x = r as unknown as Transferencia; titulo = `${nomeConta(x.conta_origem_id)} → ${nomeConta(x.conta_destino_id)}`; sub = x.obs ?? ''; valor = x.valor; break; }
      case 'distribuicoes': { const x = r as unknown as Distribuicao; titulo = nomeSocio(x.socio_id); sub = `${x.valor < 0 ? 'Aporte/crédito' : 'Recebeu'} · ${nomeConta(x.conta_id)}${x.obs ? ' · ' + x.obs : ''}`; valor = x.valor; break; }
    }
    return (
      <li key={id}>
        <span className="cresce" style={{ cursor: 'pointer' }} onClick={() => setEditar({ r })}>
          <b>{titulo}</b><small>{dataBR(r.data as string)} · {sub}</small>
        </span>
        {'conferido' in r && (r.conferido ? <span className="tag ok">✔</span> : <span className="tag alerta">?</span>)}
        {r.comprovante_id ? <button className="link" onClick={() => verComprovante(r.comprovante_id as number)} aria-label="Ver comprovante">📎</button> : null}
        <Valor v={valor} />
        {!(aba === 'distribuicoes' && r.gasto_id) && <button className="link" onClick={() => apagar(id)} aria-label="Apagar">🗑</button>}
      </li>
    );
  }

  const fechar = () => setEditar(null);
  const salvo = () => recarregar();
  const ini = editar?.r as never;

  return (
    <>
      <h1>Lançamentos</h1>
      <div className="abas">{ABAS.map(([k, t]) => <button key={k} className={aba === k ? 'on' : ''} onClick={() => setAba(k)}>{t}</button>)}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <SeletorMes mes={mes} setMes={setMes} />
        <span className="cresce suave" style={{ flex: 1, textAlign: 'right' }}>{dados?.length ?? 0} itens · <b><Valor v={total} /></b></span>
      </div>
      <Erro msg={erro} />
      <div className="card">
        {dados && !dados.length && <p className="suave">Nada lançado neste mês.</p>}
        <ul className="lista">{dados?.map(linha)}</ul>
      </div>
      <button className="fab" onClick={() => setEditar({})} aria-label="Novo">＋</button>
      {editar && aba === 'recebimentos' && <FormRecebimento inicial={ini} aoFechar={fechar} aoSalvar={salvo} />}
      {editar && aba === 'gastos' && <FormGasto inicial={ini} aoFechar={fechar} aoSalvar={salvo} />}
      {editar && aba === 'vendas' && <FormVenda inicial={ini} aoFechar={fechar} aoSalvar={salvo} />}
      {editar && aba === 'transferencias' && <FormTransferencia inicial={ini} aoFechar={fechar} aoSalvar={salvo} />}
      {editar && aba === 'distribuicoes' && <FormDistribuicao inicial={ini} aoFechar={fechar} aoSalvar={salvo} />}
    </>
  );
}
