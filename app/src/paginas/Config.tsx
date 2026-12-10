import { useEffect, useState } from 'react';
import { useApp } from '../lib/contexto';
import { parseValor } from '../lib/format';
import { ok, supabase } from '../lib/supabase';
import type { Conta, Perfil, Socio } from '../lib/tipos';
import { Erro, Modal, useAcao } from '../ui';

export default function Config() {
  const { perfil, perfis, socios, contas, recarregar } = useApp();
  const [nome, setNome] = useState(perfil?.nome ?? '');
  const [editConta, setEditConta] = useState<Partial<Conta> | null>(null);
  const [editSocio, setEditSocio] = useState<Partial<Socio> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { ocupado, erro, rodar } = useAcao();
  const somaPct = socios.filter((s) => s.ativo).reduce((s, x) => s + +x.percentual, 0);

  async function salvarPerfil() {
    await rodar(async () => {
      ok(await supabase.from('perfis').update({ nome }).eq('id', perfil!.id));
      await recarregar();
      setMsg('Perfil salvo.');
    });
  }
  async function aprovar(p: Perfil, campo: 'aprovado' | 'admin', v: boolean) {
    await rodar(async () => { ok(await supabase.from('perfis').update({ [campo]: v }).eq('id', p.id)); await recarregar(); });
  }

  return (
    <>
      <h1>Configurações</h1>
      <Erro msg={erro} />
      {msg && <div className="ok-box">{msg}</div>}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Meu perfil</h3>
        <label>Nome</label><input value={nome} onChange={(e) => setNome(e.target.value)} />
        <button style={{ marginTop: 10 }} disabled={ocupado} onClick={salvarPerfil}>Salvar</button>
      </div>

      {perfil?.admin && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Usuários</h3>
          <p className="suave" style={{ marginTop: 0 }}>Quem cria conta precisa ser aprovado aqui para ver os dados.</p>
          <ul className="lista">
            {perfis.map((p) => (
              <li key={p.id}>
                <span className="cresce"><b>{p.nome}</b><small>{p.email}</small></span>
                {p.id !== perfil.id && <>
                  <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={p.aprovado} onChange={(e) => aprovar(p, 'aprovado', e.target.checked)} />aprovado</label>
                  <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={p.admin} onChange={(e) => aprovar(p, 'admin', e.target.checked)} />admin</label>
                </>}
                {p.id === perfil.id && <span className="tag ok">você (admin)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {perfil?.admin && <IntegracaoEmail />}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Sócios {somaPct !== 100 && <span className="tag erro">soma {somaPct}%</span>}</h3>
        <ul className="lista">
          {socios.map((s) => (
            <li key={s.id} onClick={() => setEditSocio(s)} style={{ cursor: 'pointer' }}>
              <span className="cresce"><b>{s.nome}</b><small>{s.usuario_id ? 'login: ' + (perfis.find((p) => p.id === s.usuario_id)?.nome ?? '?') : 'sem login vinculado'}{!s.ativo ? ' · inativo' : ''}</small></span>
              <span className="valor">{(+s.percentual).toLocaleString('pt-BR')}%</span>
            </li>
          ))}
        </ul>
        <button className="sec mini" onClick={() => setEditSocio({ percentual: 0, ativo: true })}>＋ Sócio</button>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Contas</h3>
        <ul className="lista">
          {contas.map((c) => (
            <li key={c.id} onClick={() => setEditConta(c)} style={{ cursor: 'pointer' }}>
              <span className="cresce"><b>{c.nome}</b><small>{{ banco: 'Banco', dinheiro: 'Dinheiro', socio: 'Bolso do sócio' }[c.tipo]}{c.titular ? ' · titular: ' + c.titular : ''}{!c.ativo ? ' · inativa' : ''}</small></span>
              <small>saldo inicial {(+c.saldo_inicial).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</small>
            </li>
          ))}
        </ul>
        <button className="sec mini" onClick={() => setEditConta({ tipo: 'banco', saldo_inicial: 0, ativo: true })}>＋ Conta</button>
      </div>

      {editSocio && <FormSocio s={editSocio} perfis={perfis} aoFechar={() => setEditSocio(null)} aoSalvar={recarregar} />}
      {editConta && <FormConta c={editConta} socios={socios} aoFechar={() => setEditConta(null)} aoSalvar={recarregar} />}
    </>
  );
}

function IntegracaoEmail() {
  const [cfg, setCfg] = useState<Record<string, string> | null>(null);
  const [mostrar, setMostrar] = useState(false);
  const { ocupado, erro, rodar } = useAcao();
  const carregar = async () => {
    const linhas = ok(await supabase.from('config').select('*')) as { chave: string; valor: string }[];
    setCfg(Object.fromEntries(linhas.map((l) => [l.chave, l.valor])));
  };
  useEffect(() => { carregar().catch(() => {}); }, []);
  const salvar = (chave: string, valor: string) => rodar(async () => {
    ok(await supabase.from('config').update({ valor }).eq('chave', chave));
    await carregar();
  });
  if (!cfg) return null;
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Extrato automático por e-mail</h3>
      <Erro msg={erro} />
      <label>Token do robô do Gmail (cole no Codigo.gs)</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input readOnly value={mostrar ? cfg.token_email : '•'.repeat(24)} onFocus={(e) => mostrar && e.target.select()} />
        <button className="sec mini" onClick={() => setMostrar(!mostrar)}>{mostrar ? 'Ocultar' : 'Mostrar'}</button>
        {mostrar && <button className="sec mini" onClick={() => navigator.clipboard?.writeText(cfg.token_email)}>Copiar</button>}
      </div>
      <button className="link" disabled={ocupado} onClick={() => confirm('Gerar um token novo? O robô do Gmail vai parar até você colar o novo token nele.') &&
        salvar('token_email', crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, ''))}>Gerar novo token</button>
      <div className="linha2">
        <div><label>Conta do extrato</label><input defaultValue={cfg.extrato_conta} onBlur={(e) => e.target.value !== cfg.extrato_conta && salvar('extrato_conta', e.target.value.trim().toUpperCase())} /></div>
        <div><label>Ignorar lançamentos antes de</label><input type="date" defaultValue={cfg.extrato_data_inicio} onChange={(e) => e.target.value && salvar('extrato_data_inicio', e.target.value)} /></div>
      </div>
    </div>
  );
}

function FormSocio({ s, perfis, aoFechar, aoSalvar }: { s: Partial<Socio>; perfis: Perfil[]; aoFechar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(s.nome ?? '');
  const [pct, setPct] = useState(String(s.percentual ?? 25).replace('.', ','));
  const [usuario, setUsuario] = useState(s.usuario_id ?? '');
  const [ativo, setAtivo] = useState(s.ativo ?? true);
  const { ocupado, erro, rodar } = useAcao();
  return (
    <Modal titulo={s.id ? 'Editar sócio' : 'Novo sócio'} aoFechar={aoFechar}>
      <Erro msg={erro} />
      <label>Nome</label><input value={nome} onChange={(e) => setNome(e.target.value)} />
      <label>Percentual na distribuição (%)</label><input inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
      <label>Login vinculado</label>
      <select value={usuario} onChange={(e) => setUsuario(e.target.value)}>
        <option value="">— nenhum —</option>
        {perfis.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
      </select>
      <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ativo</label>
      <button style={{ width: '100%', marginTop: 16 }} disabled={ocupado} onClick={() => rodar(async () => {
        const d = { nome: nome.trim().toUpperCase(), percentual: parseValor(pct), usuario_id: usuario || null, ativo };
        ok(await (s.id ? supabase.from('socios').update(d).eq('id', s.id) : supabase.from('socios').insert(d)));
        aoSalvar(); aoFechar();
      })}>Salvar</button>
    </Modal>
  );
}

function FormConta({ c, socios, aoFechar, aoSalvar }: { c: Partial<Conta>; socios: Socio[]; aoFechar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(c.nome ?? '');
  const [tipo, setTipo] = useState(c.tipo ?? 'banco');
  const [socio, setSocio] = useState(String(c.socio_id ?? ''));
  const [saldo, setSaldo] = useState(String(c.saldo_inicial ?? 0).replace('.', ','));
  const [titular, setTitular] = useState(c.titular ?? '');
  const [ativo, setAtivo] = useState(c.ativo ?? true);
  const { ocupado, erro, rodar } = useAcao();
  return (
    <Modal titulo={c.id ? 'Editar conta' : 'Nova conta'} aoFechar={aoFechar}>
      <Erro msg={erro} />
      <label>Nome</label><input value={nome} onChange={(e) => setNome(e.target.value)} />
      <label>Tipo</label>
      <select value={tipo} onChange={(e) => setTipo(e.target.value as Conta['tipo'])}>
        <option value="banco">Banco</option><option value="dinheiro">Dinheiro (caixa)</option><option value="socio">Bolso de um sócio</option>
      </select>
      {tipo === 'socio' && (<><label>Sócio</label><select value={socio} onChange={(e) => setSocio(e.target.value)}>{socios.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></>)}
      {tipo === 'banco' && (<><label>Nome do titular (como aparece no PIX)</label><input value={titular} onChange={(e) => setTitular(e.target.value)} placeholder="Ex.: DAVID DA SILVA RODRIGUES" /></>)}
      <label>Saldo inicial</label><input inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} />
      <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ativa</label>
      <button style={{ width: '100%', marginTop: 16 }} disabled={ocupado} onClick={() => rodar(async () => {
        const d = { nome: nome.trim().toUpperCase(), tipo, socio_id: tipo === 'socio' && socio ? +socio : null, saldo_inicial: parseValor(saldo), titular: titular.trim() || null, ativo };
        ok(await (c.id ? supabase.from('contas').update(d).eq('id', c.id) : supabase.from('contas').insert(d)));
        aoSalvar(); aoFechar();
      })}>Salvar</button>
    </Modal>
  );
}
