/**
 * Controle de Trufas — robô que importa o extrato do Inter que chega no Gmail.
 *
 * Roda de graça dentro da sua conta Google (Google Apps Script).
 * A cada hora procura e-mails de no-reply@inter.co com o assunto
 * "Seu extrato está disponível", pega o anexo .ofx e envia ao Supabase.
 * O e-mail processado recebe o marcador "trufas-importado".
 *
 * Como instalar: veja integracao-email/COMO_INSTALAR.md
 */

// ====== PREENCHA AQUI ======
const SUPABASE_URL = 'https://SEU-PROJETO.supabase.co';
const SUPABASE_ANON_KEY = 'sua-chave-anon-ou-publishable';
const TOKEN = 'cole-o-token-que-aparece-no-app-em-Configuracoes';
// ===========================

const REMETENTE = 'no-reply@inter.co';
const MARCADOR = 'trufas-importado';
const MARCADOR_ERRO = 'trufas-erro';

/** Função principal (o gatilho chama esta). */
function importarExtratos() {
  const ok = GmailApp.getUserLabelByName(MARCADOR) || GmailApp.createLabel(MARCADOR);
  const erro = GmailApp.getUserLabelByName(MARCADOR_ERRO) || GmailApp.createLabel(MARCADOR_ERRO);
  const busca = `from:${REMETENTE} has:attachment newer_than:60d -label:${MARCADOR}`;
  const conversas = GmailApp.search(busca, 0, 30).reverse(); // mais antigos primeiro

  for (const conversa of conversas) {
    let tudoCerto = true;
    for (const msg of conversa.getMessages()) {
      if (!msg.getFrom().toLowerCase().includes(REMETENTE)) continue;
      if (!/seu extrato est/i.test(semAcento(msg.getSubject()))) continue;

      const ofx = anexosExpandidos(msg).find((a) => /\.ofx$/i.test(a.getName()));
      if (!ofx) {
        console.warn(`E-mail de ${msg.getDate()} sem anexo .ofx — anexos: ${msg.getAttachments().map((a) => a.getName()).join(', ')}`);
        tudoCerto = false;
        continue;
      }
      try {
        const resultado = enviar(lerTexto(ofx), msg.getId(), ofx.getName());
        console.log(`Extrato de ${msg.getDate()}: ${JSON.stringify(resultado)}`);
      } catch (e) {
        console.error(`Falha no e-mail de ${msg.getDate()}: ${e.message}`);
        tudoCerto = false;
      }
    }
    if (tudoCerto) { conversa.addLabel(ok); conversa.removeLabel(erro); }
    else conversa.addLabel(erro);
  }
}

function enviar(conteudo, emailId, nomeArquivo) {
  const resp = UrlFetchApp.fetch(`${SUPABASE_URL}/rest/v1/rpc/importar_extrato_email`, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    payload: JSON.stringify({ p_token: TOKEN, p_conteudo: conteudo, p_email_id: emailId, p_nome_arquivo: nomeArquivo }),
    muteHttpExceptions: true,
  });
  const codigo = resp.getResponseCode();
  if (codigo >= 300) throw new Error(`HTTP ${codigo}: ${resp.getContentText()}`);
  return JSON.parse(resp.getContentText());
}

/** Abre anexos .zip, se o banco mandar compactado. */
function anexosExpandidos(msg) {
  const lista = [];
  for (const a of msg.getAttachments()) {
    if (/\.zip$/i.test(a.getName())) {
      try { lista.push(...Utilities.unzip(a.copyBlob())); } catch (e) { console.warn(`Não consegui abrir ${a.getName()}: ${e.message}`); }
    } else lista.push(a);
  }
  return lista;
}

/** OFX de banco brasileiro costuma vir em Windows-1252 (ANSI); se vier UTF-8, usa UTF-8. */
function lerTexto(blob) {
  const utf8 = blob.getDataAsString('UTF-8');
  return utf8.includes('�') ? blob.getDataAsString('Windows-1252') : utf8;
}

function semAcento(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Rode UMA vez para criar o gatilho de hora em hora. */
function instalarGatilho() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'importarExtratos')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('importarExtratos').timeBased().everyHours(1).create();
  console.log('Gatilho criado: importarExtratos de hora em hora.');
}

/** Teste da conexão: deve mostrar {"ok":true,"vazio":true}. "Token inválido" = token errado. */
function testarConexao() {
  try {
    console.log('Conexão OK: ' + JSON.stringify(enviar('<STMTTRN>', null, 'teste.ofx')));
  } catch (e) {
    console.log('Falhou: ' + e.message);
  }
}
