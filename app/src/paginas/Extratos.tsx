import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp, useCarregar } from '../lib/contexto';
import { dataBR, moeda } from '../lib/format';
import { enviarArquivo, ok, supabase } from '../lib/supabase';
import type { Extrato, ResumoExtrato } from '../lib/tipos';
import { Erro, Valor, useAcao } from '../ui';

export function TextoResumo({ r }: { r: ResumoExtrato }) {
  if (r.ja_processado) return <span>Este extrato já tinha sido importado.</span>;
  if (r.vazio) return <span>Sem movimentação no arquivo.</span>;
  const criados = (r.recebimentos_criados ?? 0) + (r.gastos_criados ?? 0) + (r.distribuicoes_criadas ?? 0) + (r.transferencias_criadas ?? 0);
  return (
    <span>
      {r.novas ?? 0} novos no banco · {r.ja_no_app ?? 0} já estavam no app
      {criados > 0 && <> · lançados: {[
        r.recebimentos_criados && `${r.recebimentos_criados} recebimentos`,
        r.gastos_criados && `${r.gastos_criados} gastos`,
        r.distribuicoes_criadas && `${r.distribuicoes_criadas} distribuições`,
        r.transferencias_criadas && `${r.transferencias_criadas} transferências`,
      ].filter(Boolean).join(', ')}</>}
      {(r.questionamentos ?? 0) > 0 && <> · <b className="neg">{r.questionamentos} questionamento(s)</b></>}
    </span>
  );
}

export default function Extratos() {
  const { nomeConta } = useApp();
  const [resultado, setResultado] = useState<ResumoExtrato | null>(null);
  const arqRef = useRef<HTMLInputElement>(null);
  const { ocupado, erro, rodar } = useAcao();
  const { dados, erro: erroCarga, recarregar } = useCarregar(async () =>
    ok(await supabase.from('extratos').select('*').order('created_at', { ascending: false }).limit(60)) as Extrato[]);

  async function enviar(arquivo: File) {
    setResultado(null);
    await rodar(async () => {
      if (!/\.ofx$/i.test(arquivo.name)) throw new Error('Envie o arquivo .ofx do extrato (é o formato mais confiável).');
      const bytes = await arquivo.arrayBuffer();
      let texto = new TextDecoder('utf-8').decode(bytes);
      if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(bytes);
      const caminho = await enviarArquivo('extratos', arquivo);
      const { data, error } = await supabase.rpc('importar_extrato_manual', { p_conteudo: texto, p_nome_arquivo: arquivo.name, p_arquivo_path: caminho });
      if (error) throw new Error(error.message);
      setResultado(data as ResumoExtrato);
      recarregar();
    });
  }

  const ultimo = dados?.find((e) => e.resumo && !e.resumo.vazio);

  return (
    <>
      <h1>Extratos</h1>
      <p className="suave" style={{ marginTop: -6 }}>
        Os extratos que chegam no e-mail são importados sozinhos. O que estiver no banco e faltar no app é lançado;
        o que estiver no app e faltar no banco vira um <Link to="/pendencias">questionamento</Link>.
      </p>
      <Erro msg={erro || erroCarga} />
      {resultado && <div className="ok-box"><TextoResumo r={resultado} /></div>}

      {ultimo && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Última importação</h3>
          <p style={{ margin: '4px 0' }}>{nomeConta(ultimo.conta_id)} · período {dataBR(ultimo.periodo_inicio)} a {dataBR(ultimo.periodo_fim)}</p>
          {ultimo.saldo_final != null && (
            <div className="grade" style={{ marginTop: 8 }}>
              <div><small className="suave">Saldo no banco</small><br /><Valor v={+ultimo.saldo_final} /></div>
              <div><small className="suave">Saldo no app</small><br /><Valor v={+(ultimo.saldo_app ?? 0)} /></div>
              <div><small className="suave">Diferença</small><br />
                {Math.abs(+ultimo.saldo_final - +(ultimo.saldo_app ?? 0)) < 0.01 ? <span className="tag ok">✔ bate</span> : <Valor v={+ultimo.saldo_final - +(ultimo.saldo_app ?? 0)} sinal />}</div>
            </div>
          )}
        </div>
      )}

      <button className="sec" style={{ width: '100%' }} disabled={ocupado} onClick={() => arqRef.current?.click()}>
        {ocupado ? 'Importando…' : '📤 Enviar um extrato .ofx manualmente'}
      </button>
      <input ref={arqRef} type="file" accept=".ofx" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ''; }} />

      <div className="card" style={{ marginTop: 14 }}>
        <h3 style={{ marginTop: 0 }}>Histórico</h3>
        {dados && !dados.length && <p className="suave">Nenhum extrato importado ainda.</p>}
        <ul className="lista">
          {dados?.map((e) => (
            <li key={e.id}>
              <span className="cresce" style={{ whiteSpace: 'normal' }}>
                <b>{e.origem === 'email' ? '📧' : '📤'} {dataBR(e.periodo_inicio)} a {dataBR(e.periodo_fim)}</b>
                <small style={{ whiteSpace: 'normal' }}>importado em {new Date(e.created_at).toLocaleString('pt-BR')}{e.resumo && <> · <TextoResumo r={e.resumo} /></>}</small>
              </span>
              {e.saldo_final != null && <small>{moeda(e.saldo_final)}</small>}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
