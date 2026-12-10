import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApp } from '../lib/contexto';
import { enviarArquivo, ok, supabase, urlArquivo } from '../lib/supabase';
import type { Mensagem } from '../lib/tipos';

export function idConversa(a: string, b: string) {
  return 'dm:' + [a, b].sort().join(':');
}

/** Conta mensagens não lidas (todas as conversas) e atualiza em tempo real. */
export function useNaoLidas() {
  const { perfil } = useApp();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!perfil) return;
    let vivo = true;
    async function contar() {
      const leit = ok(await supabase.from('leituras').select('conversa, lido_em').eq('usuario_id', perfil!.id)) as { conversa: string; lido_em: string }[];
      const mapa = new Map(leit.map((l) => [l.conversa, l.lido_em]));
      const desde = new Date(Date.now() - 30 * 86400000).toISOString();
      const msgs = ok(await supabase.from('mensagens').select('conversa, created_at').neq('autor_id', perfil!.id).gte('created_at', desde)) as { conversa: string; created_at: string }[];
      if (vivo) setN(msgs.filter((m) => !mapa.has(m.conversa) || m.created_at > mapa.get(m.conversa)!).length);
    }
    contar().catch(() => {});
    const canal = supabase.channel('nao-lidas')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens' }, (p) => {
        const m = p.new as Mensagem;
        if (m.autor_id !== perfil.id && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('Nova mensagem - Trufas', { body: m.texto ?? '📎 anexo', icon: '/icon-192.png' });
        }
        contar().catch(() => {});
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leituras' }, () => contar().catch(() => {}))
      .subscribe();
    const aoFocar = () => contar().catch(() => {});
    window.addEventListener('focus', aoFocar);
    window.addEventListener('chat-lido', aoFocar);
    return () => { vivo = false; supabase.removeChannel(canal); window.removeEventListener('focus', aoFocar); window.removeEventListener('chat-lido', aoFocar); };
  }, [perfil]);
  return n;
}

function Anexo({ caminho }: { caminho: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { urlArquivo(caminho).then(setUrl); }, [caminho]);
  if (!url) return <small>carregando anexo…</small>;
  return /\.(png|jpe?g|webp|gif|heic)$/i.test(caminho) ? <a href={url} target="_blank"><img src={url} alt="anexo" /></a> : <a href={url} target="_blank">📎 abrir anexo</a>;
}

export default function Chat() {
  const { perfil, perfis } = useApp();
  const [conversa, setConversa] = useState('geral');
  const [msgs, setMsgs] = useState<Mensagem[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);
  const arqRef = useRef<HTMLInputElement>(null);
  const outros = perfis.filter((p) => p.aprovado && p.id !== perfil?.id);
  const nome = (id: string | null) => (id ? perfis.find((p) => p.id === id)?.nome ?? '?' : '🏦 Sistema');

  async function marcarLido(c: string) {
    await supabase.from('leituras').upsert({ usuario_id: perfil!.id, conversa: c, lido_em: new Date().toISOString() });
    window.dispatchEvent(new Event('chat-lido'));
  }

  useEffect(() => {
    if (!perfil) return;
    let vivo = true;
    supabase.from('mensagens').select('*').eq('conversa', conversa).order('created_at', { ascending: false }).limit(200)
      .then((r) => { if (vivo) setMsgs(((r.data ?? []) as Mensagem[]).reverse()); });
    marcarLido(conversa);
    const canal = supabase.channel('chat-' + conversa)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'mensagens', filter: `conversa=eq.${conversa}` }, (p) => {
        setMsgs((l) => (l.some((m) => m.id === (p.new as Mensagem).id) ? l : [...l, p.new as Mensagem]));
        if (!document.hidden) marcarLido(conversa);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'mensagens' }, (p) => setMsgs((l) => l.filter((m) => m.id !== (p.old as Mensagem).id)))
      .subscribe();
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    return () => { vivo = false; supabase.removeChannel(canal); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa, perfil]);

  useEffect(() => { fimRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  async function enviar(e?: FormEvent, arquivo?: File) {
    e?.preventDefault();
    if (!texto.trim() && !arquivo) return;
    setEnviando(true);
    try {
      const anexo_path = arquivo ? await enviarArquivo('chat', arquivo) : null;
      const r = ok(await supabase.from('mensagens').insert({ conversa, texto: arquivo ? null : texto.trim(), anexo_path }).select().single()) as Mensagem;
      setMsgs((l) => (l.some((m) => m.id === r.id) ? l : [...l, r]));
      if (!arquivo) setTexto('');
    } catch (err) {
      alert((err as Error).message);
    } finally { setEnviando(false); }
  }

  const hora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="chat">
      <div className="abas">
        <button className={conversa === 'geral' ? 'on' : ''} onClick={() => setConversa('geral')}>👥 Geral</button>
        {outros.map((p) => { const c = idConversa(perfil!.id, p.id); return <button key={p.id} className={conversa === c ? 'on' : ''} onClick={() => setConversa(c)}>{p.nome.split(' ')[0]}</button>; })}
      </div>
      <div className="msgs">
        {!msgs.length && <p className="suave" style={{ textAlign: 'center' }}>Nenhuma mensagem ainda.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`bolha ${m.autor_id === perfil?.id ? 'minha' : ''}`}
            onDoubleClick={async () => { if (m.autor_id === perfil?.id && confirm('Apagar mensagem?')) await supabase.from('mensagens').delete().eq('id', m.id); }}>
            <small>{m.autor_id === perfil?.id ? 'Você' : nome(m.autor_id)} · {hora(m.created_at)}</small>
            {m.texto}
            {m.anexo_path && <Anexo caminho={m.anexo_path} />}
          </div>
        ))}
        <div ref={fimRef} />
      </div>
      <form onSubmit={enviar}>
        <button type="button" className="sec" onClick={() => arqRef.current?.click()} aria-label="Anexar">📎</button>
        <input type="text" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Mensagem" />
        <button disabled={enviando}>➤</button>
        <input ref={arqRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(undefined, f); e.target.value = ''; }} />
      </form>
    </div>
  );
}
