import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../lib/contexto';
import { acharCliente, lerComprovante, type DadosComprovante } from '../lib/comprovante';
import { dataBR, moeda } from '../lib/format';
import { extrairTexto } from '../lib/leitorArquivo';
import { enviarArquivo, ok, supabase } from '../lib/supabase';
import type { Gasto, Recebimento } from '../lib/tipos';
import { FormGasto, FormRecebimento } from '../Formularios';
import { Erro } from '../ui';

interface Item {
  arquivo: File;
  previa: string | null;
  estado: 'lendo' | 'pronto' | 'lancado' | 'erro';
  progresso: number;
  texto?: string;
  dados?: DadosComprovante;
  duplicado?: string;
  erro?: string;
}

/** Pega arquivos compartilhados pelo app do banco (Android) que o service worker guardou. */
async function arquivosCompartilhados(): Promise<File[]> {
  if (!('caches' in window)) return [];
  const cache = await caches.open('compartilhados');
  const chaves = await cache.keys();
  const arqs: File[] = [];
  for (const k of chaves) {
    const r = await cache.match(k);
    if (r) {
      const blob = await r.blob();
      arqs.push(new File([blob], decodeURIComponent(r.headers.get('x-nome') || 'comprovante'), { type: blob.type }));
    }
    await cache.delete(k);
  }
  return arqs;
}

export default function Comprovante() {
  const { contas, clientes } = useApp();
  const [params] = useSearchParams();
  const [itens, setItens] = useState<Item[]>([]);
  const [form, setForm] = useState<null | { idx: number; comp: { id: number; caminho: string }; tipo: 'receb'; ini: Partial<Recebimento> } | { idx: number; comp: { id: number; caminho: string }; tipo: 'gasto'; ini: Partial<Gasto> }>(null);
  const salvou = useRef(false);
  const [erro, setErro] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const titulares = contas.filter((c) => c.titular).map((c) => c.titular!) ;

  const atualizar = (i: number, p: Partial<Item>) => setItens((l) => l.map((x, k) => (k === i ? { ...x, ...p } : x)));

  async function processar(arquivos: File[]) {
    const base = itens.length;
    setItens((l) => [...l, ...arquivos.map((a) => ({
      arquivo: a, previa: a.type.startsWith('image/') ? URL.createObjectURL(a) : null, estado: 'lendo' as const, progresso: 0,
    }))]);
    for (let j = 0; j < arquivos.length; j++) {
      const i = base + j;
      try {
        const texto = await extrairTexto(arquivos[j], (p) => atualizar(i, { progresso: p }));
        const dados = lerComprovante(texto, titulares);
        let duplicado: string | undefined;
        if (dados.idTransacao) {
          const { data } = await supabase.from('comprovantes').select('id, created_at').eq('id_transacao', dados.idTransacao).maybeSingle();
          if (data) duplicado = `Este comprovante já foi enviado em ${dataBR(data.created_at)}.`;
        }
        atualizar(i, { estado: 'pronto', texto, dados, duplicado });
      } catch (e) {
        atualizar(i, { estado: 'erro', erro: (e as Error).message });
      }
    }
  }

  useEffect(() => {
    if (params.get('compartilhado')) arquivosCompartilhados().then((a) => { if (a.length) processar(a); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function lancar(idx: number, tipo: 'receb' | 'gasto') {
    setErro(null);
    const it = itens[idx];
    const d = it.dados!;
    try {
      const caminho = await enviarArquivo('comprovantes', it.arquivo);
      const comp = ok(await supabase.from('comprovantes').insert({
        arquivo_path: caminho, texto: it.texto?.slice(0, 20000), id_transacao: it.duplicado ? null : d.idTransacao,
      }).select('id').single()) as { id: number };
      const banco = contas.find((c) => c.tipo === 'banco');
      salvou.current = false;
      const ref = { id: comp.id, caminho };
      if (tipo === 'receb') {
        const cli = acharCliente(d.pagador, clientes);
        setForm({ idx, comp: ref, tipo, ini: {
          data: d.data ?? undefined, valor: d.valor ?? undefined, nome_pagador: d.pagador ?? '', cliente_id: cli?.id ?? null,
          forma: 'pix', conta_id: banco?.id, origem: 'comprovante', comprovante_id: comp.id,
        } });
      } else {
        setForm({ idx, comp: ref, tipo, ini: {
          data: d.data ?? undefined, total: d.valor ?? undefined, local: d.recebedor ?? '', conta_id: banco?.id,
          origem: 'comprovante', comprovante_id: comp.id,
        } });
      }
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  /** Se fechou sem salvar, desfaz o envio do arquivo. */
  async function fecharForm() {
    const f = form;
    setForm(null);
    if (f && !salvou.current) {
      await supabase.from('comprovantes').delete().eq('id', f.comp.id);
      await supabase.storage.from('comprovantes').remove([f.comp.caminho]);
    }
  }

  return (
    <>
      <h1>Enviar comprovante</h1>
      <p className="suave" style={{ marginTop: -6 }}>Envie o print ou PDF do PIX/transferência/cupom. O app lê o valor, a data e o nome e já prepara o lançamento.</p>
      <Erro msg={erro} />
      {!titulares.length && <div className="aviso">Dica: cadastre o <b>nome do titular</b> da conta do banco em Configurações para o app saber sozinho se o PIX é entrada ou saída.</div>}
      <div className="acoes" style={{ marginBottom: 14 }}>
        <button onClick={() => camRef.current?.click()}>📷 Tirar foto</button>
        <button className="sec" onClick={() => inputRef.current?.click()}>📁 Escolher arquivos</button>
      </div>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { processar([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={inputRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { processar([...(e.target.files ?? [])]); e.target.value = ''; }} />

      {itens.map((it, i) => (
        <div className="card" key={i}>
          <div style={{ display: 'flex', gap: 12 }}>
            {it.previa ? <img src={it.previa} alt="" style={{ width: 72, height: 96, objectFit: 'cover', borderRadius: 8 }} /> : <div style={{ fontSize: 40 }}>📄</div>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <small className="suave">{it.arquivo.name}</small>
              {it.estado === 'lendo' && <><p style={{ margin: '6px 0' }}>Lendo comprovante…</p><div className="barra"><div style={{ width: `${Math.max(5, it.progresso * 100)}%` }} /></div></>}
              {it.estado === 'erro' && <div className="erro-box">Não consegui ler: {it.erro}</div>}
              {it.estado === 'lancado' && <p className="pos"><b>✔ Lançado</b></p>}
              {it.estado === 'pronto' && it.dados && (
                <>
                  <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{it.dados.valor != null ? moeda(it.dados.valor) : 'Valor não encontrado'}</div>
                  <small>{it.dados.data ? dataBR(it.dados.data) : 'data ?'} · {it.dados.tipo.toUpperCase()}
                    {it.dados.direcao === 'entrada' && <> · <span className="tag ok">ENTRADA</span></>}
                    {it.dados.direcao === 'saida' && <> · <span className="tag erro">SAÍDA</span></>}</small>
                  {it.dados.pagador && <div><small>De: <b>{it.dados.pagador}</b></small></div>}
                  {it.dados.recebedor && <div><small>Para: <b>{it.dados.recebedor}</b></small></div>}
                  {it.dados.pagador && it.dados.direcao !== 'saida' && (() => { const c = acharCliente(it.dados.pagador, clientes); return c ? <div><span className="tag ok">Cliente: {c.nome}</span></div> : <div><span className="tag alerta">Cliente novo</span></div>; })()}
                </>
              )}
            </div>
          </div>
          {it.duplicado && <div className="aviso" style={{ marginTop: 8 }}>⚠️ {it.duplicado}</div>}
          {it.estado === 'pronto' && (
            <div className="acoes" style={{ marginTop: 10 }}>
              <button className={it.dados?.direcao === 'saida' ? 'sec' : ''} onClick={() => lancar(i, 'receb')}>💰 Lançar recebimento</button>
              <button className={it.dados?.direcao === 'saida' ? '' : 'sec'} onClick={() => lancar(i, 'gasto')}>🛒 Lançar gasto</button>
            </div>
          )}
          {it.texto && <details style={{ marginTop: 8 }}><summary className="suave">Texto lido</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: '.75rem' }}>{it.texto}</pre></details>}
        </div>
      ))}

      {form?.tipo === 'receb' && <FormRecebimento inicial={form.ini} aoFechar={fecharForm} aoSalvar={() => { salvou.current = true; atualizar(form.idx, { estado: 'lancado' }); }} />}
      {form?.tipo === 'gasto' && <FormGasto inicial={form.ini} aoFechar={fecharForm} aoSalvar={() => { salvou.current = true; atualizar(form.idx, { estado: 'lancado' }); }} />}
    </>
  );
}
