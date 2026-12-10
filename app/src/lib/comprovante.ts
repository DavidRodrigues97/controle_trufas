// Interpreta o texto de um comprovante (PIX, transferência, boleto ou cupom)
// e devolve os dados para lançar automaticamente.

import { normNome, parseData, parseValor, semAcento, similaridadeNome } from './format';

export type Direcao = 'entrada' | 'saida' | 'desconhecida';

export interface DadosComprovante {
  valor: number | null;
  data: string | null;
  pagador: string | null;
  recebedor: string | null;
  direcao: Direcao;
  idTransacao: string | null;
  tipo: 'pix' | 'transferencia' | 'boleto' | 'cupom' | 'outro';
}

const RX_VALOR = /R\$\s*-?\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/i;

const CAB_PAGADOR = /^(quem pagou|pagador|dados do pagador|origem|conta de origem|de|remetente|quem enviou|dados de quem pagou|debitado de|enviado por)\s*:?$/i;
const CAB_RECEBEDOR = /^(quem recebeu|recebedor|dados do recebedor|destino|conta de destino|para|favorecido|beneficiario|destinatario|dados do favorecido|dados de quem recebeu|creditado para|enviado para|dados do beneficiario)\s*:?$/i;
const INLINE_PAGADOR = /^(pagador|de|origem|remetente|nome do pagador|quem pagou)\s*:\s*(.+)$/i;
const INLINE_RECEBEDOR = /^(recebedor|para|destino|favorecido|beneficiario|destinatario|nome do favorecido|nome do recebedor|quem recebeu)\s*:\s*(.+)$/i;

/** Palavras que indicam que a linha NÃO é um nome de pessoa/empresa. */
const NAO_NOME = /\b(cpf|cnpj|agencia|conta|banco|instituicao|chave|pix|valor|data|hora|tipo|id|autenticacao|comprovante|transacao|transferencia|pagamento|saldo|ispb|codigo)\b|r\$|\d{3}/i;

function pareceNome(l: string): boolean {
  const s = semAcento(l).trim();
  if (s.length < 3 || s.length > 80) return false;
  if (NAO_NOME.test(s)) return false;
  if (!/^[A-Za-z][A-Za-z .'&-]+$/.test(s)) return false;
  return s.split(/\s+/).length >= 2 || s.length >= 6;
}

function limparNome(s: string): string {
  return s.replace(/^nome\s*:?\s*/i, '').replace(/\s{2,}/g, ' ').trim().toUpperCase();
}

/** Procura o nome dentro de uma seção (linhas após o cabeçalho). */
function nomeNaSecao(linhas: string[], inicio: number): string | null {
  for (let i = inicio; i < Math.min(linhas.length, inicio + 8); i++) {
    const l = linhas[i];
    if (CAB_PAGADOR.test(semAcento(l)) || CAB_RECEBEDOR.test(semAcento(l))) break;
    const m = l.match(/^nome(?: completo)?\s*:?\s*(.*)$/i);
    if (m) {
      if (m[1] && pareceNome(m[1])) return limparNome(m[1]);
      if (linhas[i + 1] && pareceNome(linhas[i + 1])) return limparNome(linhas[i + 1]);
    }
  }
  for (let i = inicio; i < Math.min(linhas.length, inicio + 5); i++) {
    if (pareceNome(linhas[i])) return limparNome(linhas[i]);
  }
  return null;
}

function extrairValor(linhas: string[], texto: string): number | null {
  // 1) linha com rótulo de valor
  for (let i = 0; i < linhas.length; i++) {
    const l = semAcento(linhas[i]).toLowerCase();
    if (/^(valor|valor pago|valor da transferencia|valor do pix|valor total|total a pagar|valor a pagar|total)\b/.test(l)) {
      const m = linhas[i].match(RX_VALOR) || (linhas[i + 1] || '').match(RX_VALOR);
      if (m) return parseValor(m[1]);
      const n = (linhas[i] + ' ' + (linhas[i + 1] || '')).match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
      if (n) return parseValor(n[1]);
    }
  }
  // 2) primeiro "R$ x,xx" do texto
  const m = texto.match(RX_VALOR);
  return m ? parseValor(m[1]) : null;
}

function extrairData(linhas: string[]): string | null {
  for (const l of linhas) {
    if (/data|realizad|efetuad|hora|em\s/i.test(l)) {
      const d = parseData(l);
      if (d) return d;
    }
  }
  for (const l of linhas) {
    const d = parseData(l);
    if (d) return d;
  }
  return null;
}

export function extrairIdTransacao(texto: string): string | null {
  const compacto = texto.replace(/\s+/g, '');
  const m = compacto.match(/[Ee]\d{8}\d{12}[A-Za-z0-9]{11}/);
  if (m) return m[0].toUpperCase();
  const a = texto.match(/(?:autentica[cç][aã]o|id da transa[cç][aã]o|c[oó]digo da transa[cç][aã]o)\s*:?\s*([A-Za-z0-9.\-/]{10,})/i);
  return a ? a[1].toUpperCase() : null;
}

export function lerComprovante(texto: string, titulares: string[] = []): DadosComprovante {
  const linhas = texto.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const semAc = semAcento(texto).toLowerCase();

  let pagador: string | null = null;
  let recebedor: string | null = null;
  for (let i = 0; i < linhas.length; i++) {
    const l = semAcento(linhas[i]);
    let m;
    if (!pagador && (m = l.match(INLINE_PAGADOR)) && pareceNome(m[2])) pagador = limparNome(linhas[i].split(':').slice(1).join(':'));
    else if (!recebedor && (m = l.match(INLINE_RECEBEDOR)) && pareceNome(m[2])) recebedor = limparNome(linhas[i].split(':').slice(1).join(':'));
    else if (!pagador && CAB_PAGADOR.test(l)) pagador = nomeNaSecao(linhas, i + 1);
    else if (!recebedor && CAB_RECEBEDOR.test(l)) recebedor = nomeNaSecao(linhas, i + 1);
  }

  let tipo: DadosComprovante['tipo'] = 'outro';
  if (/\bpix\b/.test(semAc)) tipo = 'pix';
  else if (/boleto|linha digitavel|codigo de barras/.test(semAc)) tipo = 'boleto';
  else if (/ted|doc|transferencia/.test(semAc)) tipo = 'transferencia';
  else if (/cupom|nfc-?e|nota fiscal|cnpj.*total|qtd|qtde/.test(semAc)) tipo = 'cupom';

  // Direção: compara com o(s) titular(es) da conta da empresa
  let direcao: Direcao = 'desconhecida';
  const ehTitular = (n: string | null) => !!n && titulares.some((t) => t && similaridadeNome(n, t) >= 0.8);
  if (ehTitular(recebedor) && !ehTitular(pagador)) direcao = 'entrada';
  else if (ehTitular(pagador) && !ehTitular(recebedor)) direcao = 'saida';
  else if (/pix recebido|voce recebeu|transferencia recebida|recebimento/.test(semAc)) direcao = 'entrada';
  else if (/pix enviado|voce enviou|transferencia enviada|pagamento (efetuado|realizado)|comprovante de pagamento/.test(semAc)) direcao = 'saida';
  else if (tipo === 'boleto' || tipo === 'cupom') direcao = 'saida';

  return {
    valor: extrairValor(linhas, texto),
    data: extrairData(linhas),
    pagador,
    recebedor,
    direcao,
    idTransacao: extrairIdTransacao(texto),
    tipo,
  };
}

/** Encontra o cliente mais parecido com um nome (comprovante/extrato). */
export function acharCliente<T extends { id: number; nome: string; nomes_pix?: string[] | null }>(
  nome: string | null | undefined,
  clientes: T[],
  minimo = 0.75,
): T | null {
  if (!nome) return null;
  const alvo = normNome(nome);
  let melhor: T | null = null;
  let nota = 0;
  for (const c of clientes) {
    for (const n of [c.nome, ...(c.nomes_pix ?? [])]) {
      if (normNome(n) === alvo) return c;
      const s = similaridadeNome(nome, n);
      if (s > nota) { nota = s; melhor = c; }
    }
  }
  return nota >= minimo ? melhor : null;
}
