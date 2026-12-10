import { useState, type FormEvent } from 'react';
import { useApp } from './lib/contexto';
import { hoje, parseValor } from './lib/format';
import { ok, supabase } from './lib/supabase';
import type { Distribuicao, Gasto, Recebimento, Transferencia, Venda } from './lib/tipos';
import { Erro, Modal, useAcao } from './ui';

type Props<T> = { inicial?: Partial<T>; aoFechar: () => void; aoSalvar?: (registro: T) => void };

const num = (v: unknown) => (v == null || v === '' ? '' : String(v).replace('.', ','));

function SelCliente({ valor, setValor, obrigatorio }: { valor: string; setValor: (v: string) => void; obrigatorio?: boolean }) {
  const { clientes } = useApp();
  return (
    <>
      <input list="lista-clientes" value={valor} onChange={(e) => setValor(e.target.value)} required={obrigatorio}
        placeholder="Digite o nome do cliente" />
      <datalist id="lista-clientes">
        {clientes.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.nome}>{c.apelido ?? ''}</option>)}
      </datalist>
    </>
  );
}

/** Acha o cliente pelo nome digitado; se não existir, cria. */
async function garantirCliente(nome: string, clientes: { id: number; nome: string }[]): Promise<number | null> {
  const n = nome.trim();
  if (!n) return null;
  const achado = clientes.find((c) => c.nome.toLowerCase() === n.toLowerCase());
  if (achado) return achado.id;
  const novo = ok(await supabase.from('clientes').insert({ nome: n.toUpperCase(), nomes_pix: [] }).select('id').single()) as { id: number };
  return novo.id;
}

async function salvar<T extends { id?: number }>(tabela: string, id: number | undefined, dados: object): Promise<T> {
  const q = id ? supabase.from(tabela).update(dados).eq('id', id) : supabase.from(tabela).insert(dados);
  return ok(await q.select().single()) as T;
}

export function FormVenda({ inicial, aoFechar, aoSalvar }: Props<Venda>) {
  const { clientes, nomeCliente, socios, perfil, recarregar } = useApp();
  const [cliente, setCliente] = useState(nomeCliente(inicial?.cliente_id));
  const [data, setData] = useState(inicial?.data ?? hoje());
  const [qtd, setQtd] = useState(String(inicial?.quantidade ?? ''));
  const [valor, setValor] = useState(num(inicial?.valor));
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '');
  const meuSocio = socios.find((s) => s.usuario_id === perfil?.id)?.id;
  const [socio, setSocio] = useState(String(inicial?.socio_id ?? meuSocio ?? ''));
  const { ocupado, erro, rodar } = useAcao();

  async function enviar(e: FormEvent) {
    e.preventDefault();
    await rodar(async () => {
      const cliente_id = await garantirCliente(cliente, clientes);
      const r = await salvar<Venda>('vendas', inicial?.id, {
        cliente_id, data, quantidade: qtd ? +qtd : null, valor: parseValor(valor), descricao: descricao || null, socio_id: socio ? +socio : null,
      });
      await recarregar();
      aoSalvar?.(r);
      aoFechar();
    });
  }
  return (
    <Modal titulo={inicial?.id ? 'Editar venda' : 'Nova venda (fiado)'} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <Erro msg={erro} />
        <label>Cliente</label>
        <SelCliente valor={cliente} setValor={setCliente} obrigatorio />
        <div className="linha2">
          <div><label>Data</label><input type="date" value={data} onChange={(e) => setData(e.target.value)} required /></div>
          <div><label>Quantidade (opcional)</label><input inputMode="numeric" value={qtd} onChange={(e) => setQtd(e.target.value.replace(/\D/g, ''))} /></div>
        </div>
        <label>Valor total (R$)</label>
        <input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required placeholder="0,00" />
        <label>Descrição (opcional)</label>
        <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: 3 trufas maracujá" />
        <label>Quem vendeu</label>
        <select value={socio} onChange={(e) => setSocio(e.target.value)}>
          <option value="">—</option>
          {socios.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
        </select>
        <button disabled={ocupado} style={{ width: '100%', marginTop: 16 }}>{ocupado ? 'Salvando…' : 'Salvar venda'}</button>
      </form>
    </Modal>
  );
}

export function FormRecebimento({ inicial, aoFechar, aoSalvar }: Props<Recebimento>) {
  const { clientes, nomeCliente, contas, recarregar } = useApp();
  const contasCaixa = contas.filter((c) => c.tipo !== 'socio' && c.ativo);
  const [cliente, setCliente] = useState(nomeCliente(inicial?.cliente_id));
  const [pagador, setPagador] = useState(inicial?.nome_pagador ?? '');
  const [data, setData] = useState(inicial?.data ?? hoje());
  const [valor, setValor] = useState(num(inicial?.valor));
  const [forma, setForma] = useState<Recebimento['forma']>(inicial?.forma ?? 'pix');
  const contaPadrao = (f: string) => contasCaixa.find((c) => (f === 'dinheiro' ? c.tipo === 'dinheiro' : c.tipo === 'banco'))?.id;
  const [conta, setConta] = useState(String(inicial?.conta_id ?? contaPadrao(inicial?.forma ?? 'pix') ?? ''));
  const [abate, setAbate] = useState(inicial?.abate_fiado ?? true);
  const [obs, setObs] = useState(inicial?.obs ?? '');
  const { ocupado, erro, rodar } = useAcao();

  async function enviar(e: FormEvent) {
    e.preventDefault();
    await rodar(async () => {
      const cliente_id = await garantirCliente(cliente, clientes);
      // guarda o nome do comprovante como "nome PIX" do cliente para reconhecer da próxima vez
      if (cliente_id && pagador) {
        const c = clientes.find((x) => x.id === cliente_id);
        const p = pagador.trim().toUpperCase();
        if (c && c.nome.toUpperCase() !== p && !c.nomes_pix.includes(p)) {
          await supabase.from('clientes').update({ nomes_pix: [...c.nomes_pix, p] }).eq('id', cliente_id);
        }
      }
      const r = await salvar<Recebimento>('recebimentos', inicial?.id, {
        cliente_id, nome_pagador: pagador || cliente || null, data, valor: parseValor(valor), forma, conta_id: +conta,
        abate_fiado: abate, obs: obs || null,
        ...(inicial?.id ? {} : { origem: inicial?.origem ?? 'manual', comprovante_id: inicial?.comprovante_id ?? null, conferido: inicial?.conferido ?? false }),
      });
      await recarregar();
      aoSalvar?.(r);
      aoFechar();
    });
  }
  return (
    <Modal titulo={inicial?.id ? 'Editar recebimento' : 'Novo recebimento'} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <Erro msg={erro} />
        <label>Cliente</label>
        <SelCliente valor={cliente} setValor={setCliente} />
        <label>Nome de quem pagou (como aparece no PIX)</label>
        <input value={pagador} onChange={(e) => setPagador(e.target.value)} />
        <div className="linha2">
          <div><label>Data</label><input type="date" value={data} onChange={(e) => setData(e.target.value)} required /></div>
          <div><label>Valor (R$)</label><input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required placeholder="0,00" /></div>
        </div>
        <div className="linha2">
          <div><label>Forma</label>
            <select value={forma} onChange={(e) => { const f = e.target.value as Recebimento['forma']; setForma(f); setConta(String(contaPadrao(f) ?? conta)); }}>
              <option value="pix">PIX</option><option value="dinheiro">Dinheiro</option><option value="outro">Outro</option>
            </select></div>
          <div><label>Entrou na conta</label>
            <select value={conta} onChange={(e) => setConta(e.target.value)} required>
              {contas.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select></div>
        </div>
        <label className="check" style={{ marginTop: 12 }}>
          <input type="checkbox" checked={abate} onChange={(e) => setAbate(e.target.checked)} /> Abater do fiado do cliente
        </label>
        <label>Observação</label>
        <input value={obs} onChange={(e) => setObs(e.target.value)} />
        <button disabled={ocupado} style={{ width: '100%', marginTop: 16 }}>{ocupado ? 'Salvando…' : 'Salvar recebimento'}</button>
      </form>
    </Modal>
  );
}

export function FormGasto({ inicial, aoFechar, aoSalvar }: Props<Gasto>) {
  const { contas, recarregar } = useApp();
  const [data, setData] = useState(inicial?.data ?? hoje());
  const [local, setLocal] = useState(inicial?.local ?? '');
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '');
  const [bruto, setBruto] = useState(num(inicial?.total_bruto));
  const [desconto, setDesconto] = useState(num(inicial?.desconto || ''));
  const [total, setTotal] = useState(num(inicial?.total));
  const [conta, setConta] = useState(String(inicial?.conta_id ?? contas.find((c) => c.tipo === 'banco')?.id ?? ''));
  const [obs, setObs] = useState(inicial?.obs ?? '');
  const { ocupado, erro, rodar } = useAcao();
  const contaSel = contas.find((c) => c.id === +conta);

  function calcTotal(b: string, d: string) {
    if (b) setTotal(num((parseValor(b) - parseValor(d)).toFixed(2)));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    await rodar(async () => {
      const r = await salvar<Gasto>('gastos', inicial?.id, {
        data, local: local.toUpperCase(), descricao: descricao.toUpperCase() || null,
        total_bruto: bruto ? parseValor(bruto) : parseValor(total), desconto: parseValor(desconto), total: parseValor(total),
        conta_id: +conta, obs: obs || null,
        ...(inicial?.id ? {} : { origem: inicial?.origem ?? 'manual', comprovante_id: inicial?.comprovante_id ?? null, conferido: inicial?.conferido ?? false }),
      });
      // Pago do bolso de um sócio => gera crédito (aporte) para ele, como na planilha
      await supabase.from('distribuicoes').delete().eq('gasto_id', r.id);
      if (contaSel?.tipo === 'socio' && contaSel.socio_id) {
        ok(await supabase.from('distribuicoes').insert({
          data, socio_id: contaSel.socio_id, valor: -r.total, conta_id: null, gasto_id: r.id,
          obs: `Pagou do bolso: ${r.local}`,
        }));
      }
      await recarregar();
      aoSalvar?.(r);
      aoFechar();
    });
  }
  return (
    <Modal titulo={inicial?.id ? 'Editar gasto' : 'Novo gasto'} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <Erro msg={erro} />
        <div className="linha2">
          <div><label>Data</label><input type="date" value={data} onChange={(e) => setData(e.target.value)} required /></div>
          <div><label>Local</label><input value={local} onChange={(e) => setLocal(e.target.value)} required placeholder="Ex.: OLIANCHI" list="locais" /></div>
        </div>
        <datalist id="locais">{['OLIANCHI', 'ASSAÍ', 'ATACADÃO', 'CAMPOS', 'DOCEPAN', 'SEGURO CONTA'].map((l) => <option key={l} value={l} />)}</datalist>
        <label>O que comprou</label>
        <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: CHOCOLATE 2KG" />
        <div className="linha2">
          <div><label>Total sem desconto</label><input inputMode="decimal" value={bruto} onChange={(e) => { setBruto(e.target.value); calcTotal(e.target.value, desconto); }} /></div>
          <div><label>Desconto</label><input inputMode="decimal" value={desconto} onChange={(e) => { setDesconto(e.target.value); calcTotal(bruto, e.target.value); }} /></div>
        </div>
        <label>Total pago (R$)</label>
        <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} required />
        <label>Pago com</label>
        <select value={conta} onChange={(e) => setConta(e.target.value)} required>
          {contas.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.id}>{c.nome}{c.tipo === 'socio' ? ' (do bolso)' : ''}</option>)}
        </select>
        {contaSel?.tipo === 'socio' && <div className="aviso" style={{ marginTop: 8 }}>Será registrado um crédito para o sócio na distribuição (ele pagou do próprio bolso).</div>}
        <label>Observação</label>
        <input value={obs} onChange={(e) => setObs(e.target.value)} />
        <button disabled={ocupado} style={{ width: '100%', marginTop: 16 }}>{ocupado ? 'Salvando…' : 'Salvar gasto'}</button>
      </form>
    </Modal>
  );
}

export function FormTransferencia({ inicial, aoFechar, aoSalvar }: Props<Transferencia>) {
  const { contas } = useApp();
  const caixa = contas.filter((c) => c.ativo);
  const [data, setData] = useState(inicial?.data ?? hoje());
  const [origem, setOrigem] = useState(String(inicial?.conta_origem_id ?? caixa.find((c) => c.tipo === 'dinheiro')?.id ?? ''));
  const [destino, setDestino] = useState(String(inicial?.conta_destino_id ?? caixa.find((c) => c.tipo === 'banco')?.id ?? ''));
  const [valor, setValor] = useState(num(inicial?.valor));
  const [obs, setObs] = useState(inicial?.obs ?? '');
  const { ocupado, erro, rodar } = useAcao();
  async function enviar(e: FormEvent) {
    e.preventDefault();
    await rodar(async () => {
      const r = await salvar<Transferencia>('transferencias', inicial?.id, {
        data, conta_origem_id: +origem, conta_destino_id: +destino, valor: parseValor(valor), obs: obs || null,
      });
      aoSalvar?.(r);
      aoFechar();
    });
  }
  return (
    <Modal titulo={inicial?.id ? 'Editar transferência' : 'Transferência entre contas'} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <Erro msg={erro} />
        <div className="linha2">
          <div><label>Saiu de</label><select value={origem} onChange={(e) => setOrigem(e.target.value)}>{caixa.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></div>
          <div><label>Entrou em</label><select value={destino} onChange={(e) => setDestino(e.target.value)}>{caixa.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></div>
        </div>
        <div className="linha2">
          <div><label>Data</label><input type="date" value={data} onChange={(e) => setData(e.target.value)} required /></div>
          <div><label>Valor</label><input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required /></div>
        </div>
        <label>Observação</label><input value={obs} onChange={(e) => setObs(e.target.value)} />
        <button disabled={ocupado || origem === destino} style={{ width: '100%', marginTop: 16 }}>Salvar</button>
      </form>
    </Modal>
  );
}

export function FormDistribuicao({ inicial, aoFechar, aoSalvar }: Props<Distribuicao>) {
  const { socios, contas } = useApp();
  const [data, setData] = useState(inicial?.data ?? hoje());
  const [socio, setSocio] = useState(String(inicial?.socio_id ?? socios[0]?.id ?? ''));
  const [tipo, setTipo] = useState<'retirada' | 'aporte'>((inicial?.valor ?? 1) < 0 ? 'aporte' : 'retirada');
  const [valor, setValor] = useState(num(inicial?.valor != null ? Math.abs(inicial.valor) : ''));
  const [conta, setConta] = useState(inicial?.id ? String(inicial.conta_id ?? '') : String(inicial?.conta_id ?? contas.find((c) => c.tipo === 'banco')?.id ?? ''));
  const [obs, setObs] = useState(inicial?.obs ?? '');
  const { ocupado, erro, rodar } = useAcao();
  async function enviar(e: FormEvent) {
    e.preventDefault();
    await rodar(async () => {
      const v = Math.abs(parseValor(valor));
      const r = await salvar<Distribuicao>('distribuicoes', inicial?.id, {
        data, socio_id: +socio, valor: tipo === 'aporte' ? -v : v, conta_id: conta ? +conta : null, obs: obs || null,
        fechamento: inicial?.fechamento ?? null,
      });
      aoSalvar?.(r);
      aoFechar();
    });
  }
  return (
    <Modal titulo={inicial?.id ? 'Editar distribuição' : 'Distribuição / aporte'} aoFechar={aoFechar}>
      <form onSubmit={enviar}>
        <Erro msg={erro} />
        <div className="abas">
          <button type="button" className={tipo === 'retirada' ? 'on' : ''} onClick={() => setTipo('retirada')}>Sócio recebeu</button>
          <button type="button" className={tipo === 'aporte' ? 'on' : ''} onClick={() => setTipo('aporte')}>Sócio colocou dinheiro</button>
        </div>
        <div className="linha2">
          <div><label>Sócio</label><select value={socio} onChange={(e) => setSocio(e.target.value)}>{socios.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}</select></div>
          <div><label>Data</label><input type="date" value={data} onChange={(e) => setData(e.target.value)} required /></div>
        </div>
        <label>Valor</label><input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} required />
        <label>{tipo === 'retirada' ? 'Saiu da conta' : 'Entrou na conta'}</label>
        <select value={conta} onChange={(e) => setConta(e.target.value)}>
          <option value="">CAPITAL (não movimenta conta)</option>
          {contas.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
        <label>Observação</label><input value={obs} onChange={(e) => setObs(e.target.value)} />
        <button disabled={ocupado} style={{ width: '100%', marginTop: 16 }}>Salvar</button>
      </form>
    </Modal>
  );
}
