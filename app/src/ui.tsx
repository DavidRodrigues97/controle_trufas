import { useState, type ReactNode } from 'react';
import { moeda } from './lib/format';

export function Modal({ titulo, aoFechar, children }: { titulo: string; aoFechar: () => void; children: ReactNode }) {
  return (
    <div className="modal-fundo" onClick={aoFechar}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <h2 style={{ flex: 1 }}>{titulo}</h2>
          <button className="link" onClick={aoFechar} aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Valor({ v, sinal }: { v: number; sinal?: boolean }) {
  const cls = sinal ? (v > 0 ? 'pos' : v < 0 ? 'neg' : '') : '';
  return <span className={`valor ${cls}`}>{moeda(v)}</span>;
}

export function Erro({ msg }: { msg: string | null | undefined }) {
  return msg ? <div className="erro-box">{msg}</div> : null;
}

/** Botão que executa uma ação assíncrona mostrando "aguarde" e capturando erro. */
export function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function rodar(fn: () => Promise<unknown>) {
    setOcupado(true);
    setErro(null);
    try { await fn(); return true; } catch (e) { setErro((e as Error).message ?? String(e)); return false; } finally { setOcupado(false); }
  }
  return { ocupado, erro, rodar, setErro };
}

export function SeletorMes({ mes, setMes }: { mes: string; setMes: (m: string) => void }) {
  return <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} style={{ maxWidth: 180 }} />;
}

export function mesAtual(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function intervaloMes(mes: string): [string, string] {
  const [a, m] = mes.split('-').map(Number);
  const fim = new Date(a, m, 1);
  return [`${mes}-01`, `${fim.getFullYear()}-${String(fim.getMonth() + 1).padStart(2, '0')}-01`];
}
