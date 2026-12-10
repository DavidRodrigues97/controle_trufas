import { useState } from 'react';
import { useApp, useCarregar } from '../lib/contexto';
import { dataBR } from '../lib/format';
import { ok, supabase } from '../lib/supabase';
import type { Pendencia } from '../lib/tipos';
import { FormDistribuicao, FormGasto, FormRecebimento, FormTransferencia } from '../Formularios';
import { Erro, Valor, useAcao } from '../ui';

const ROTULO = { recebimentos: 'Recebimento', gastos: 'Gasto', distribuicoes: 'Distribuição', transferencias: 'Transferência' };

export default function Pendencias() {
  const { perfil, contas, nomeConta } = useApp();
  const [ver, setVer] = useState<'aberta' | 'fechadas'>('aberta');
  const [editar, setEditar] = useState<{ p: Pendencia; r: Record<string, unknown> } | null>(null);
  const { ocupado, erro, rodar } = useAcao();
  const dinheiro = contas.find((c) => c.tipo === 'dinheiro');

  const { dados, erro: erroCarga, recarregar } = useCarregar(async () => {
    let qy = supabase.from('pendencias').select('*').order('data', { ascending: false }).limit(200);
    qy = ver === 'aberta' ? qy.eq('status', 'aberta') : qy.neq('status', 'aberta');
    const pend = ok(await qy) as Pendencia[];
    // carrega os lançamentos questionados
    const regs: Record<string, Record<string, unknown>> = {};
    for (const t of Object.keys(ROTULO)) {
      const ids = pend.filter((p) => p.tabela === t).map((p) => p.registro_id);
      if (!ids.length) continue;
      for (const r of ok(await supabase.from(t).select('*').in('id', ids)) as Record<string, unknown>[]) regs[`${t}:${r.id}`] = r;
    }
    return { pend, regs };
  }, [ver]);

  async function fechar(p: Pendencia, status: 'resolvida' | 'ignorada', resolucao: string) {
    ok(await supabase.from('pendencias').update({ status, resolucao, resolvido_por: perfil!.id, resolvido_em: new Date().toISOString() }).eq('id', p.id));
  }

  const corrigido = () => { const p = editar?.p; if (p) acao(() => fechar(p, 'resolvida', 'Corrigido manualmente')); };
  const acao = (fn: () => Promise<void>) => rodar(async () => { await fn(); recarregar(); });

  return (
    <>
      <h1>Pendências</h1>
      <p className="suave" style={{ marginTop: -6 }}>Lançamentos do app que não apareceram no extrato do banco. Se o valor foi digitado errado,
        o lançamento certo já entrou pelo extrato: é só apagar este.</p>
      <div className="abas">
        <button className={ver === 'aberta' ? 'on' : ''} onClick={() => setVer('aberta')}>Abertas</button>
        <button className={ver === 'fechadas' ? 'on' : ''} onClick={() => setVer('fechadas')}>Resolvidas</button>
      </div>
      <Erro msg={erro || erroCarga} />
      {dados && !dados.pend.length && <div className="ok-box">{ver === 'aberta' ? '✔ Nenhuma pendência. Tudo bate com o banco!' : 'Nada por aqui.'}</div>}

      {dados?.pend.map((p) => {
        const r = dados.regs[`${p.tabela}:${p.registro_id}`];
        const temConta = p.tabela === 'recebimentos' || p.tabela === 'gastos';
        return (
          <div className="card" key={p.id}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span style={{ flex: 1 }}>
                <b>{ROTULO[p.tabela]} · {p.descricao || '—'}</b><br />
                <small className="suave">{dataBR(p.data)}{r && 'conta_id' in r ? ` · ${nomeConta(r.conta_id as number)}` : ''}{r?.obs ? ` · ${r.obs}` : ''}</small>
              </span>
              <Valor v={+p.valor} sinal />
            </div>
            {p.status === 'aberta' ? (
              r ? (
                <div className="acoes" style={{ marginTop: 10 }}>
                  {temConta && dinheiro && <button className="mini" disabled={ocupado} onClick={() => acao(async () => {
                    ok(await supabase.from(p.tabela).update({ conta_id: dinheiro.id, ...(p.tabela === 'recebimentos' ? { forma: 'dinheiro' } : {}) }).eq('id', p.registro_id));
                    await fechar(p, 'resolvida', 'Era em dinheiro: conta alterada');
                  })}>💵 Foi em dinheiro</button>}
                  <button className="mini sec" onClick={() => setEditar({ p, r })}>✏️ Corrigir</button>
                  <button className="mini sec" disabled={ocupado} onClick={() => confirm('Apagar este lançamento? (provavelmente duplicado ou lançado errado)') && acao(async () => {
                    ok(await supabase.from(p.tabela).delete().eq('id', p.registro_id));
                    await fechar(p, 'resolvida', 'Lançamento apagado');
                  })}>🗑 Apagar</button>
                  <button className="mini sec" disabled={ocupado} onClick={() => { const m = prompt('Por que está certo? (opcional)'); if (m !== null) acao(() => fechar(p, 'ignorada', m || 'Confirmado como correto')); }}>✔ Está certo</button>
                </div>
              ) : (
                <div className="acoes" style={{ marginTop: 10 }}>
                  <small className="suave">O lançamento não existe mais.</small>
                  <button className="mini sec" onClick={() => acao(() => fechar(p, 'resolvida', 'Lançamento apagado'))}>Fechar</button>
                </div>
              )
            ) : (
              <p style={{ margin: '8px 0 0' }}><span className={`tag ${p.status === 'resolvida' ? 'ok' : ''}`}>{p.status}</span> <small>{p.resolucao}</small></p>
            )}
          </div>
        );
      })}

      {editar?.p.tabela === 'recebimentos' && <FormRecebimento inicial={editar.r as never} aoFechar={() => setEditar(null)} aoSalvar={corrigido} />}
      {editar?.p.tabela === 'gastos' && <FormGasto inicial={editar.r as never} aoFechar={() => setEditar(null)} aoSalvar={corrigido} />}
      {editar?.p.tabela === 'distribuicoes' && <FormDistribuicao inicial={editar.r as never} aoFechar={() => setEditar(null)} aoSalvar={corrigido} />}
      {editar?.p.tabela === 'transferencias' && <FormTransferencia inicial={editar.r as never} aoFechar={() => setEditar(null)} aoSalvar={corrigido} />}
    </>
  );
}
