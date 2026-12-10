import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp, useCarregar } from '../lib/contexto';
import { dataBR, moeda } from '../lib/format';
import { ok, supabase } from '../lib/supabase';
import type { Cliente, Recebimento, SaldoCliente, Venda } from '../lib/tipos';
import { FormRecebimento, FormVenda } from '../Formularios';
import { Erro, Modal, Valor, useAcao } from '../ui';

type Mov = { tipo: 'venda'; r: Venda } | { tipo: 'pag'; r: Recebimento };

export default function ClienteDetalhe() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const { recarregar: recarregarApp, nomeConta } = useApp();
  const [form, setForm] = useState<null | { tipo: 'venda'; r?: Venda } | { tipo: 'pag'; r?: Partial<Recebimento> } | { tipo: 'editar' }>(null);
  const { dados, erro, recarregar } = useCarregar(async () => {
    const [c, s, v, r] = await Promise.all([
      supabase.from('clientes').select('*').eq('id', id).single(),
      supabase.from('v_saldo_clientes').select('*').eq('id', id).single(),
      supabase.from('vendas').select('*').eq('cliente_id', id).order('data', { ascending: false }),
      supabase.from('recebimentos').select('*').eq('cliente_id', id).order('data', { ascending: false }),
    ]);
    return { cliente: ok(c) as Cliente, saldo: ok(s) as SaldoCliente, vendas: ok(v) as Venda[], pags: ok(r) as Recebimento[] };
  }, [id]);

  if (erro) return <Erro msg={erro} />;
  if (!dados) return <p>Carregando…</p>;
  const { cliente, saldo } = dados;
  const movs: Mov[] = [
    ...dados.vendas.map((r) => ({ tipo: 'venda' as const, r })),
    ...dados.pags.map((r) => ({ tipo: 'pag' as const, r })),
  ].sort((a, b) => b.r.data.localeCompare(a.r.data) || b.r.id - a.r.id);
  const devendo = Number(saldo.saldo_devedor);

  const tel = cliente.telefone?.replace(/\D/g, '');
  const msgCobranca = encodeURIComponent(`Oi ${cliente.apelido || cliente.nome.split(' ')[0]}! Tudo bem? 🍫 Passando para lembrar do saldo das trufas: ${moeda(devendo)}. Pode pagar por PIX ou dinheiro. Obrigado!`);

  async function apagar(m: Mov) {
    if (!confirm('Apagar este lançamento?')) return;
    ok(await supabase.from(m.tipo === 'venda' ? 'vendas' : 'recebimentos').delete().eq('id', m.r.id));
    recarregar();
  }

  return (
    <>
      <button className="link" onClick={() => nav(-1)}>‹ Voltar</button>
      <h1>{cliente.apelido || cliente.nome}</h1>
      {cliente.apelido && <p className="suave" style={{ marginTop: -8 }}>{cliente.nome}</p>}
      <div className="grade">
        <div className="kpi"><small>Saldo devedor</small><b className={devendo > 0 ? 'neg' : 'pos'}><Valor v={devendo} /></b></div>
        <div className="kpi"><small>Total comprado</small><b><Valor v={Number(saldo.total_vendido)} /></b></div>
        <div className="kpi"><small>Total pago (fiado)</small><b><Valor v={Number(saldo.total_pago)} /></b></div>
      </div>
      <div className="acoes" style={{ margin: '14px 0' }}>
        <button onClick={() => setForm({ tipo: 'venda' })}>＋ Venda</button>
        <button onClick={() => setForm({ tipo: 'pag', r: { cliente_id: id, valor: devendo > 0 ? devendo : undefined } })}>＋ Pagamento</button>
        {tel && devendo > 0 && <a className="btn sec" href={`https://wa.me/55${tel}?text=${msgCobranca}`} target="_blank">💬 Cobrar no WhatsApp</a>}
        <button className="sec" onClick={() => setForm({ tipo: 'editar' })}>✏️ Editar cliente</button>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Histórico</h3>
        {!movs.length && <p className="suave">Sem lançamentos.</p>}
        <ul className="lista">
          {movs.map((m) => (
            <li key={m.tipo + m.r.id}>
              <span className="cresce" onClick={() => setForm(m.tipo === 'venda' ? { tipo: 'venda', r: m.r } : { tipo: 'pag', r: m.r })} style={{ cursor: 'pointer' }}>
                <b>{m.tipo === 'venda' ? `🍫 Venda${m.r.quantidade ? ` · ${m.r.quantidade} un` : ''}` : `💰 Pagamento ${m.r.forma === 'dinheiro' ? 'dinheiro' : 'PIX'}`}</b>
                <small>{dataBR(m.r.data)}
                  {m.tipo === 'venda' && m.r.descricao ? ` · ${m.r.descricao}` : ''}
                  {m.tipo === 'pag' ? ` · ${nomeConta(m.r.conta_id)}${m.r.abate_fiado ? '' : ' · não abate fiado'}${m.r.conferido ? ' · ✔ conferido' : ''}` : ''}</small>
              </span>
              <span className={`valor ${m.tipo === 'venda' ? 'neg' : 'pos'}`}>{m.tipo === 'venda' ? '+' : '−'}{moeda(m.r.valor)}</span>
              <button className="link" onClick={() => apagar(m)} aria-label="Apagar">🗑</button>
            </li>
          ))}
        </ul>
      </div>

      {form?.tipo === 'venda' && <FormVenda inicial={form.r ?? { cliente_id: id }} aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
      {form?.tipo === 'pag' && <FormRecebimento inicial={form.r} aoFechar={() => setForm(null)} aoSalvar={recarregar} />}
      {form?.tipo === 'editar' && <EditarCliente cliente={cliente} aoFechar={() => setForm(null)} aoSalvar={() => { recarregar(); recarregarApp(); }} />}
    </>
  );
}

function EditarCliente({ cliente, aoFechar, aoSalvar }: { cliente: Cliente; aoFechar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(cliente.nome);
  const [apelido, setApelido] = useState(cliente.apelido ?? '');
  const [telefone, setTelefone] = useState(cliente.telefone ?? '');
  const [nomesPix, setNomesPix] = useState(cliente.nomes_pix.join('\n'));
  const [obs, setObs] = useState(cliente.obs ?? '');
  const [ativo, setAtivo] = useState(cliente.ativo);
  const { ocupado, erro, rodar } = useAcao();
  return (
    <Modal titulo="Editar cliente" aoFechar={aoFechar}>
      <Erro msg={erro} />
      <label>Nome</label><input value={nome} onChange={(e) => setNome(e.target.value)} />
      <label>Apelido (como vocês chamam)</label><input value={apelido} onChange={(e) => setApelido(e.target.value)} />
      <label>WhatsApp (com DDD)</label><input inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
      <label>Outros nomes que aparecem no PIX (um por linha)</label>
      <textarea value={nomesPix} onChange={(e) => setNomesPix(e.target.value)} placeholder="Ex.: nome do marido que paga por ela" />
      <label>Observação</label><input value={obs} onChange={(e) => setObs(e.target.value)} />
      <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Cliente ativo</label>
      <button disabled={ocupado} style={{ width: '100%', marginTop: 16 }} onClick={() => rodar(async () => {
        ok(await supabase.from('clientes').update({
          nome: nome.trim().toUpperCase(), apelido: apelido.trim() || null, telefone: telefone.trim() || null,
          nomes_pix: nomesPix.split('\n').map((s) => s.trim().toUpperCase()).filter(Boolean), obs: obs || null, ativo,
        }).eq('id', cliente.id));
        aoSalvar(); aoFechar();
      })}>Salvar</button>
    </Modal>
  );
}
