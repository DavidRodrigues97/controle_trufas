// Utilitários de dinheiro, datas e nomes (pt-BR)

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function moeda(v: number | null | undefined): string {
  return brl.format(Number(v ?? 0));
}

/** "1.234,56" | "R$ 10,00" | "-12,5" | "10.50" -> número */
export function parseValor(txt: string | number | null | undefined): number {
  if (typeof txt === 'number') return txt;
  if (!txt) return 0;
  let s = String(txt).replace(/R\$|\s/g, '').trim();
  const neg = /^-|^\(|-$/.test(s);
  s = s.replace(/[()\-+]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  if (isNaN(n)) return 0;
  return Math.round((neg ? -n : n) * 100) / 100;
}

const MESES: Record<string, number> = {
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8,
  setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Aceita dd/mm/aaaa, dd/mm/aa, aaaa-mm-dd, "10 DEZ 2026", "10 de dezembro de 2026". Retorna aaaa-mm-dd. */
export function parseData(txt: string | null | undefined): string | null {
  if (!txt) return null;
  const s = semAcento(String(txt)).toLowerCase();
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let a = +m[3];
    if (a < 100) a += 2000;
    return `${a}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  m = s.match(/(\d{1,2})\s*(?:de\s+)?([a-z]{3,9})\.?\s*(?:de\s+)?(\d{4})/);
  if (m) {
    const mes = MESES[m[2]] ?? MESES[m[2].slice(0, 3)];
    if (mes) return `${m[3]}-${pad(mes)}-${pad(+m[1])}`;
  }
  return null;
}

export function dataBR(iso: string | null | undefined): string {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function hoje(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function mesBR(iso: string): string {
  const [a, m] = iso.split('-');
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${nomes[+m - 1]}/${a}`;
}

export function diasEntre(a: string, b: string): number {
  return Math.abs((Date.parse(a) - Date.parse(b)) / 86400000);
}

export function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Normaliza um nome para comparação: sem acento, maiúsculo, só letras. */
export function normNome(s: string | null | undefined): string {
  return semAcento(s ?? '').toUpperCase().replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const PREPOSICOES = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);

/** Similaridade 0..1 entre dois nomes (tolerante a nomes abreviados/cortados). */
export function similaridadeNome(a: string | null | undefined, b: string | null | undefined): number {
  const ta = normNome(a).split(' ').filter((t) => t && !PREPOSICOES.has(t));
  const tb = normNome(b).split(' ').filter((t) => t && !PREPOSICOES.has(t));
  if (!ta.length || !tb.length) return 0;
  const casa = (x: string, y: string) =>
    x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y)) ||
    (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
  let iguais = 0;
  const usados = new Set<number>();
  for (const x of ta) {
    const j = tb.findIndex((y, k) => !usados.has(k) && casa(x, y));
    if (j >= 0) { usados.add(j); iguais++; }
  }
  // primeiro nome igual pesa mais
  const bonusPrimeiro = ta[0] === tb[0] ? 0.15 : 0;
  const porMenor = iguais / Math.min(ta.length, tb.length);
  const porMaior = iguais / Math.max(ta.length, tb.length);
  return Math.min(1, porMenor * 0.6 + porMaior * 0.25 + bonusPrimeiro);
}
