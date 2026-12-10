#!/usr/bin/env node
// Lê a planilha do Google (link compartilhado) e gera supabase/02_importar_planilha.sql
// Uso:  node scripts/importar-planilha.mjs
// Configuração (não vai para o GitHub): scripts/planilha.config.json (modelo em planilha.config.exemplo.json)
// Depois cole o SQL gerado no SQL Editor do Supabase (depois do 01_schema.sql).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const arqConfig = path.join(raiz, 'scripts', 'planilha.config.json');
if (!fs.existsSync(arqConfig)) {
  console.error('Crie scripts/planilha.config.json a partir de scripts/planilha.config.exemplo.json');
  process.exit(1);
}
const CFG = JSON.parse(fs.readFileSync(arqConfig, 'utf8'));
const ID = process.argv[2] || CFG.planilha_id;
const saida = path.join(raiz, 'supabase', '02_importar_planilha.sql');

// Ajustes fixos que estavam dentro das fórmulas do Resumo
const SALDO_INICIAL = CFG.saldo_inicial;           // { DINHEIRO: n, INTER: n }
const AJUSTES = CFG.ajustes_socios ?? [];          // [{ data, socio, valor, obs }]
const ESPERADO = CFG.esperado;                     // { contas: {...}, socios: {...} } do Resumo
const SOCIOS = Object.keys(ESPERADO.socios);

async function aba(nome) {
  const url = `https://docs.google.com/spreadsheets/d/${ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(nome)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Falha ao baixar aba ${nome}: ${r.status}`);
  return csv(await r.text());
}

function csv(texto) {
  const linhas = [];
  let campo = '', linha = [], aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ',') { linha.push(campo); campo = ''; }
    else if (c === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

const valor = (s) => {
  if (!s) return 0;
  const neg = s.includes('-');
  const n = parseFloat(s.replace(/[R$\s.-]/g, '').replace(',', '.'));
  return isNaN(n) ? 0 : Math.round((neg ? -n : n) * 100) / 100;
};
const data = (s) => { const m = s?.match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const q = (s) => (s == null || s === '' ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
const r2 = (n) => Math.round(n * 100) / 100;

const GENERICOS = /^(DINHEIRO|VARIADOS|PAGAMENTOS VARIADOS)\b/;

function separarNome(bruto) {
  const nome = bruto.trim().replace(/\s+/g, ' ').toUpperCase();
  const m = nome.match(/^(.*?)\s*\((.*)\)\s*$/);
  return m ? { nome: m[1].trim(), obs: m[2].trim() } : { nome, obs: null };
}

const [recebidos, gastos, transf, dist] = await Promise.all([aba('Recebidos'), aba('Gastos'), aba('Transferencias'), aba('Distribuições')]);

// ---------- Recebidos ----------
const rec = recebidos.slice(1).filter((l) => data(l[0]) && valor(l[2])).map((l) => {
  const { nome, obs } = separarNome(l[1] || '');
  const generico = GENERICOS.test(nome) || !nome;
  return { data: data(l[0]), pagador: nome, cliente: generico ? null : nome, valor: valor(l[2]), conta: (l[3] || 'INTER').trim().toUpperCase(),
    obs: [obs, l[4]].filter(Boolean).join(' · ') || null };
});
// Une nomes quase iguais (erros de digitação): o mais usado vira o nome, os outros viram "nomes PIX"
const chave = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '');
function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const uso = new Map();
for (const r of rec) if (r.cliente) uso.set(r.cliente, (uso.get(r.cliente) ?? 0) + 1);
const nomesOrdenados = [...uso.keys()].sort((a, b) => uso.get(b) - uso.get(a) || a.localeCompare(b));
const principal = new Map(); // variação -> nome principal
const variacoes = new Map(); // principal -> [variações]
for (const n of nomesOrdenados) {
  const alvo = [...variacoes.keys()].find((p) => chave(p).length >= 12 && distancia(chave(p), chave(n)) <= 2);
  if (alvo) { principal.set(n, alvo); variacoes.get(alvo).push(n); }
  else { principal.set(n, n); variacoes.set(n, []); }
}
for (const r of rec) if (r.cliente) r.cliente = principal.get(r.cliente);
const clientes = [...variacoes.keys()].sort();
const unidos = [...variacoes].filter(([, v]) => v.length);
if (unidos.length) console.log('Clientes unidos (erro de digitação):\n' + unidos.map(([p, v]) => `  ${p}  <=  ${v.join(' | ')}`).join('\n'));

// ---------- Gastos ----------
const gas = gastos.slice(1).filter((l) => data(l[0]) && valor(l[5])).map((l) => ({
  data: data(l[0]), local: l[1].trim().toUpperCase(), descricao: l[2].trim().toUpperCase() || null,
  bruto: valor(l[3]), desconto: valor(l[4]), total: valor(l[5]), conta: (l[6] || 'INTER').trim().toUpperCase(),
  obs: l[7]?.trim() ? `Comprovante (planilha): ${l[7].trim()}` : null,
}));

// ---------- Transferências ----------
const tra = transf.slice(1).filter((l) => data(l[0]) && valor(l[3])).map((l) => ({
  data: data(l[0]), origem: l[1].trim().toUpperCase(), destino: l[2].trim().toUpperCase(), valor: valor(l[3]),
}));

// ---------- Distribuições ----------
const dis = dist.slice(1).filter((l) => data(l[0]) && valor(l[2])).map((l) => ({
  data: data(l[0]), socio: l[1].trim().toUpperCase(), valor: valor(l[2]), conta: (l[3] || '').trim().toUpperCase(), obs: null, gasto: null,
}));
// Vincula aportes (valor negativo em CAPITAL) ao gasto pago do bolso, para não duplicar
for (const d of dis) {
  if (d.valor < 0 && d.conta === 'CAPITAL') {
    const g = gas.find((g) => g.data === d.data && Math.abs(g.total + d.valor) < 0.01 && !['INTER', 'DINHEIRO'].includes(g.conta));
    if (g) { d.gasto = g; d.obs = `Pagou do bolso: ${g.local}`; } else d.obs = 'Aporte de capital';
  }
}
for (const a of AJUSTES) dis.push({ data: a.data, socio: a.socio, valor: a.valor, conta: 'CAPITAL', obs: a.obs, gasto: null });

// Nomes completos dos sócios (tabela de dados bancários ao lado, na aba Distribuições)
const nomesSocios = {};
for (const l of dist.slice(1)) {
  const completo = (l[6] || '').trim().toUpperCase();
  if (!completo) continue;
  const curto = completo.split(/\s+/)[0];
  if (SOCIOS.includes(curto)) (nomesSocios[curto] ??= []).push(completo);
}

// ---------- Conferência dos saldos (mesmas fórmulas da planilha) ----------
const soma = (arr, f) => r2(arr.reduce((s, x) => s + f(x), 0));
const saldos = {};
for (const c of ['DINHEIRO', 'INTER']) {
  saldos[c] = r2(SALDO_INICIAL[c]
    + soma(rec.filter((r) => r.conta === c), (r) => r.valor)
    - soma(gas.filter((g) => g.conta === c), (g) => g.total)
    - soma(dis.filter((d) => d.conta === c), (d) => d.valor)
    - soma(tra.filter((t) => t.origem === c), (t) => t.valor)
    + soma(tra.filter((t) => t.destino === c), (t) => t.valor));
}
const socios = {};
for (const s of SOCIOS) socios[s] = soma(dis.filter((d) => d.socio === s), (d) => d.valor);

console.log(`Recebimentos: ${rec.length} (R$ ${soma(rec, (r) => r.valor)}) · Clientes: ${clientes.length}`);
console.log(`Gastos: ${gas.length} (R$ ${soma(gas, (g) => g.total)}) · Transferências: ${tra.length} · Distribuições: ${dis.length}`);
let okTudo = true;
for (const [k, v] of Object.entries(saldos)) { const e = ESPERADO.contas[k]; const bate = Math.abs(v - e) < 0.01; okTudo &&= bate; console.log(`Saldo ${k}: ${v} (planilha ${e}) ${bate ? 'OK' : 'DIFERENTE'}`); }
for (const [k, v] of Object.entries(socios)) { const e = ESPERADO.socios[k]; const bate = Math.abs(v - e) < 0.01; okTudo &&= bate; console.log(`Sócio ${k}: ${v} (planilha ${e}) ${bate ? 'OK' : 'DIFERENTE'}`); }
if (!okTudo) console.log('\n⚠️  Algum saldo não bateu com o Resumo da planilha. Confira antes de importar (a planilha pode ter mudado).');

// ---------- SQL ----------
const sql = [];
sql.push(`-- Gerado por scripts/importar-planilha.mjs em ${new Date().toISOString()}
-- Importa o histórico da planilha "Controle de Trufas". Rode UMA vez, depois do 01_schema.sql.
begin;

do $$ begin
  if exists (select 1 from recebimentos where origem = 'planilha') then
    raise exception 'A planilha já foi importada antes. Nada foi alterado.';
  end if;
end $$;

-- Sócios e contas pessoais
insert into socios (nome, percentual) values
${SOCIOS.map((s) => `  (${q(s)}, ${r2(100 / SOCIOS.length)})`).join(',\n')}
on conflict (nome) do nothing;
insert into contas (nome, tipo, socio_id) select s.nome, 'socio', s.id from socios s on conflict (nome) do nothing;
${Object.entries(CFG.contas_extra_socio ?? {}).map(([c, s]) => `insert into contas (nome, tipo, socio_id) select ${q(c)}, 'socio', id from socios where nome = ${q(s)} on conflict (nome) do nothing;`).join('\n')}

-- Saldos iniciais (estavam somados nas fórmulas do Resumo)
update contas set saldo_inicial = ${SALDO_INICIAL.INTER} where nome = 'INTER';
update contas set saldo_inicial = ${SALDO_INICIAL.DINHEIRO} where nome = 'DINHEIRO';
`);

sql.push(`-- Clientes (${clientes.length})
insert into clientes (nome, nomes_pix) values
${clientes.map((c) => `  (${q(c)}, ${variacoes.get(c).length ? `array[${variacoes.get(c).map(q).join(', ')}]` : "'{}'"})`).join(',\n')};
`);

sql.push(`-- Recebimentos (${rec.length}) — histórico: não abate fiado (não havia vendas lançadas)
insert into recebimentos (data, cliente_id, nome_pagador, valor, forma, conta_id, abate_fiado, origem, conferido, obs)
select v.data::date, c.id, v.pagador, v.valor, case when k.tipo = 'dinheiro' then 'dinheiro' else 'pix' end, k.id, false, 'planilha', true, v.obs
from (values
${rec.map((r) => `  (${q(r.data)}, ${q(r.pagador)}, ${q(r.cliente)}, ${r.valor}, ${q(r.conta)}, ${q(r.obs)})`).join(',\n')}
) as v(data, pagador, cliente, valor, conta, obs)
join contas k on k.nome = v.conta
left join clientes c on c.nome = v.cliente;
`);

sql.push(`-- Gastos (${gas.length})
insert into gastos (data, local, descricao, total_bruto, desconto, total, conta_id, origem, conferido, obs)
select v.data::date, v.local, v.descricao, v.bruto, v.desconto, v.total, k.id, 'planilha', true, v.obs
from (values
${gas.map((g) => `  (${q(g.data)}, ${q(g.local)}, ${q(g.descricao)}, ${g.bruto}, ${g.desconto}, ${g.total}, ${q(g.conta)}, ${q(g.obs)})`).join(',\n')}
) as v(data, local, descricao, bruto, desconto, total, conta, obs)
join contas k on k.nome = v.conta;
`);

if (tra.length) sql.push(`-- Transferências (${tra.length})
insert into transferencias (data, conta_origem_id, conta_destino_id, valor, conferido)
select v.data::date, o.id, d.id, v.valor, true
from (values
${tra.map((t) => `  (${q(t.data)}, ${q(t.origem)}, ${q(t.destino)}, ${t.valor})`).join(',\n')}
) as v(data, origem, destino, valor)
join contas o on o.nome = v.origem join contas d on d.nome = v.destino;
`);

sql.push(`-- Distribuições (${dis.length}); CAPITAL = não movimenta conta
insert into distribuicoes (data, socio_id, valor, conta_id, gasto_id, conferido, obs)
select v.data::date, s.id, v.valor, k.id,
  (select g.id from gastos g join contas gk on gk.id = g.conta_id
    where v.g_local is not null and g.data = v.data::date and g.total = v.g_total and g.local = v.g_local and gk.tipo = 'socio' limit 1),
  true, v.obs
from (values
${dis.map((d) => `  (${q(d.data)}, ${q(d.socio)}, ${d.valor}, ${q(d.conta === 'CAPITAL' ? null : d.conta)}, ${q(d.gasto?.local)}, ${d.gasto ? d.gasto.total : 'null::numeric'}, ${q(d.obs)})`).join(',\n')}
) as v(data, socio, valor, conta, g_local, g_total, obs)
join socios s on s.nome = v.socio
left join contas k on k.nome = v.conta;
`);

sql.push(`-- Nomes dos sócios como aparecem no PIX (para reconhecer distribuições no extrato)
alter table socios add column if not exists nomes_pix text[] not null default '{}';
${Object.entries(nomesSocios).map(([s, n]) => `update socios set nomes_pix = array[${n.map(q).join(', ')}] where nome = ${q(s)};`).join('\n')}
`);

sql.push(`-- Conferência: deve mostrar ${Object.entries(ESPERADO.contas).map(([k, v]) => `${k}=${v}`).join(', ')} e ${Object.values(ESPERADO.socios)[0]} para cada sócio
select nome, saldo from v_saldo_contas where tipo <> 'socio';
select nome, total_recebido from v_saldo_socios;

commit;
`);

fs.writeFileSync(saida, sql.join('\n'));
console.log(`\nSQL gerado em ${saida}`);
