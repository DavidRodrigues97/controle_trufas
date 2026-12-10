// Testa o SQL do Supabase (esquema, importação da planilha e extrato automático)
// num Postgres em memória (PGlite), simulando as partes do Supabase.
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(__dirname, '../../supabase');
const ler = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
let db: PGlite;
let token: string;
let temPlanilha = false;

const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const um = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0];

function ofx(inicio: string, fim: string, saldo: number, linhas: [string, number, string][]) {
  return `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0077<ACCTID>123</BANKACCTFROM>
<BANKTRANLIST><DTSTART>${inicio}<DTEND>${fim}
${linhas.map(([d, v, memo], i) => `<STMTTRN><TRNTYPE>${v > 0 ? 'CREDIT' : 'DEBIT'}<DTPOSTED>${d}<TRNAMT>${v.toFixed(2)}<FITID>${d}${i}<MEMO>${memo}</STMTTRN>`).join('\n')}
</BANKTRANLIST><LEDGERBAL><BALAMT>${saldo.toFixed(2)}<DTASOF>${fim}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
}
const importar = async (conteudo: string, emailId: string | null) =>
  (await um<{ r: Record<string, number | boolean> }>('select importar_extrato_email($1, $2, $3, $4) r', [token, conteudo, emailId, 'extrato.ofx'])).r;

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm, unaccent } });
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (id serial primary key, bucket_id text, name text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    create publication supabase_realtime;`);
  await db.exec(ler('01_schema.sql'));
  // O 02 tem dados reais da planilha e não vai para o GitHub; se existir, é testado também
  temPlanilha = fs.existsSync(path.join(dir, '02_importar_planilha.sql'));
  if (temPlanilha) await db.exec(ler('02_importar_planilha.sql'));
  await db.exec(ler('03_extrato_automatico.sql'));
  await db.exec(ler('03_extrato_automatico.sql')); // pode rodar de novo sem quebrar
  token = (await um<{ valor: string }>("select valor from config where chave = 'token_email'"))!.valor;
}, 60000);

describe('importação da planilha', () => {
  it('saldos iguais ao Resumo da planilha', async (ctx) => {
    const arq = path.resolve(__dirname, '../../scripts/planilha.config.json');
    if (!temPlanilha || !fs.existsSync(arq)) ctx.skip();
    const esperado = JSON.parse(fs.readFileSync(arq, 'utf8')).esperado;
    for (const [nome, v] of Object.entries(esperado.contas)) {
      const r = await um<{ saldo: string }>('select saldo from v_saldo_contas where nome = $1', [nome]);
      expect(Number(r!.saldo)).toBeCloseTo(v as number, 2);
    }
    for (const [nome, v] of Object.entries(esperado.socios)) {
      const r = await um<{ total_recebido: string }>('select total_recebido from v_saldo_socios where nome = $1', [nome]);
      expect(Number(r!.total_recebido)).toBeCloseTo(v as number, 2);
    }
  });
});

describe('extrato automático', () => {
  it('recusa token errado', async () => {
    await expect(db.query("select importar_extrato_email('errado', '<STMTTRN>', 'x')")).rejects.toThrow(/Token inválido/);
  });

  it('casa, lança o que falta e questiona o que sobra', async () => {
    // Dados de teste (fictícios)
    await db.query("insert into clientes (nome) values ('BEATRIZ MORAES LIMA')");
    await db.query("insert into socios (nome, percentual) values ('GISELE', 25) on conflict (nome) do nothing");
    await db.query("update socios set nomes_pix = array['GISELE TESTE OLIVEIRA'] where nome = 'GISELE'");
    const saldoAntes = Number((await um<{ saldo: string }>("select saldo from v_saldo_contas where nome = 'INTER'"))!.saldo);
    // Lançamentos feitos no app antes do extrato chegar
    const cli = (await um<{ id: number }>("insert into clientes (nome) values ('MARIA APARECIDA SOUZA') returning id"))!.id;
    await db.query("insert into vendas (cliente_id, valor, data) values ($1, 30, '2026-11-02')", [cli]);
    await db.query("insert into recebimentos (data, cliente_id, nome_pagador, valor, conta_id) values ('2026-11-03', $1, 'MARIA APARECIDA SOUZA', 20, (select id from contas where nome='INTER'))", [cli]);
    // este não vai aparecer no extrato (era dinheiro, lançado errado no INTER)
    await db.query("insert into recebimentos (data, nome_pagador, valor, conta_id) values ('2026-11-05', 'JOAO', 15, (select id from contas where nome='INTER'))");

    const r = await importar(ofx('20261101', '20261110', saldoAntes + 20 + 10 + 35 - 132.98 - 100 + 50 - 3.5, [
      ['20261104', 20, 'Pix recebido: "Cp :00416968-MARIA APARECIDA SOUZA"'],           // já no app (data diferente)
      ['20261104', 10, 'Pix recebido: "Cp :00416968-MARIA APARECIDA DE SOUZA"'],        // cliente existente, nome com "DE"
      ['20261106', 35, 'Pix recebido: "Cp :18236120-BEATRIZ MORAES LIMA"'],               // cliente já cadastrado
      ['20261107', -132.98, 'Pix enviado: "Cp :18236120-OLIANCHI COMERCIO DE ALIMENTOS"'], // gasto novo
      ['20261108', -100, 'Pix enviado: "Cp :00360305-GISELE TESTE OLIVEIRA"'],    // distribuição p/ sócia
      ['20261109', 50, 'DEPOSITO EM DINHEIRO'],                                          // transferência
      ['20261110', -3.5, 'SEGURO CONTA'],
    ]), 'email-1');
    expect(r).toMatchObject({ novas: 7, ja_no_app: 1, recebimentos_criados: 2, gastos_criados: 2, distribuicoes_criadas: 1, transferencias_criadas: 1, questionamentos: 1 });
    expect(Number(r.saldo_banco)).toBeCloseTo(Number(r.saldo_app) - 15, 2); // diferença = o lançamento questionado

    // o pagamento de R$10 foi para a cliente certa e abateu o fiado
    const fiado = await um<{ saldo_devedor: string }>('select saldo_devedor from v_saldo_clientes where id = $1', [cli]);
    expect(fiado!.saldo_devedor).toBe('0.00');
    // não criou cliente duplicado para a Ana Laura
    expect((await um<{ n: number }>("select count(*)::int n from clientes where nome like 'BEATRIZ MORAES%'"))!.n).toBe(1);
    const pend = await q<{ descricao: string; valor: string }>("select descricao, valor from pendencias where status='aberta'");
    expect(pend).toEqual([{ descricao: 'JOAO', valor: '15.00' }]);
    const msg = await um<{ texto: string; autor_id: string | null }>("select texto, autor_id from mensagens order by id desc limit 1");
    expect(msg!.autor_id).toBeNull();
    expect(msg!.texto).toContain('Pendências');
  });

  it('não reprocessa o mesmo e-mail nem duplica linhas de extratos sobrepostos', async () => {
    expect(await importar('<STMTTRN>', 'email-1')).toMatchObject({ ja_processado: true });
    const antes = (await um<{ n: number }>('select count(*)::int n from recebimentos'))!.n;
    // extrato do dia seguinte: repete o período + 1 lançamento novo
    const r = await importar(ofx('20261101', '20261111', 0, [
      ['20261104', 20, 'Pix recebido: "Cp :00416968-MARIA APARECIDA SOUZA"'],
      ['20261104', 10, 'Pix recebido: "Cp :00416968-MARIA APARECIDA DE SOUZA"'],
      ['20261106', 35, 'Pix recebido: "Cp :18236120-BEATRIZ MORAES LIMA"'],
      ['20261107', -132.98, 'Pix enviado: "Cp :18236120-OLIANCHI COMERCIO DE ALIMENTOS"'],
      ['20261108', -100, 'Pix enviado: "Cp :00360305-GISELE TESTE OLIVEIRA"'],
      ['20261109', 50, 'DEPOSITO EM DINHEIRO'],
      ['20261110', -3.5, 'SEGURO CONTA'],
      ['20261111', 5, 'Pix recebido: "Cp :1-FULANO NOVO DA SILVA"'],
    ]), 'email-2');
    expect(r).toMatchObject({ novas: 1, recebimentos_criados: 1, questionamentos: 0 });
    expect((await um<{ n: number }>('select count(*)::int n from recebimentos'))!.n).toBe(antes + 1);
  });

  it('questionamento some quando o lançamento é corrigido', async () => {
    await db.query("update recebimentos set conta_id = (select id from contas where nome='DINHEIRO') where nome_pagador = 'JOAO'");
    const r = await importar(ofx('20261112', '20261112', 0, [['20261112', 7, 'Pix recebido: "Cp :1-FULANO NOVO DA SILVA"']]), 'email-3');
    expect(r).toMatchObject({ questionamentos_resolvidos: 1 });
    expect((await um<{ n: number }>("select count(*)::int n from pendencias where status='aberta'"))!.n).toBe(0);
  });

  it('linhas antes da data de início são ignoradas', async () => {
    const r = await importar(ofx('20260601', '20260630', 0, [['20260615', 99, 'Pix recebido: "Cp :1-ALGUEM"']]), 'email-4');
    expect(r).toMatchObject({ linhas: 1, antes_do_corte: 1, novas: 0 });
  });
});

describe('teste de conexão do robô', () => {
  it('OFX sem lançamentos não deixa registro', async () => {
    const antes = (await um<{ n: number }>('select count(*)::int n from extratos'))!.n;
    expect(await importar('<STMTTRN>', null)).toMatchObject({ ok: true, vazio: true });
    expect((await um<{ n: number }>('select count(*)::int n from extratos'))!.n).toBe(antes);
  });
});
