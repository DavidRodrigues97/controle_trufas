# Robô do extrato no Gmail (grátis)

Ele roda dentro da sua conta Google (Google Apps Script). Não precisa de servidor nem de cartão.
De hora em hora ele procura no Gmail os e-mails de **no-reply@inter.co** com o assunto
**"Seu extrato está disponível"**, pega o anexo **.ofx** e manda para o Supabase.
Lá o sistema:

- **lança sozinho** o que está no extrato e falta no app: entrada vira recebimento, PIX para sócio vira distribuição, depósito/saque vira transferência com o Dinheiro, e o resto vira gasto;
- **liga** o que já estava no app (mesmo valor, data até 3 dias de diferença) e marca como conferido;
- **questiona** o que está no app (conta INTER) e não apareceu no extrato. Isso aparece em *Pendências* e no chat.

Pode pedir o extrato todo dia, inclusive com períodos repetidos: nada é lançado duas vezes.

## Por que OFX (e não PDF ou CSV)
O OFX é o formato de troca de dados bancários: cada lançamento vem com data, valor com sinal e
descrição em campos separados. O CSV depende de colunas e formatação de números que o banco pode mudar.
O PDF é feito para leitura humana, e tirar dados dele é adivinhação. Os outros anexos são ignorados.

## Passo a passo (uma vez, ~10 min)

> Antes: rode no Supabase (SQL Editor) o arquivo `supabase/03_extrato_automatico.sql`, depois do 01 e do 02.

1. No app, vá em **Mais → Configurações → Extrato automático por e-mail**, clique **Mostrar** e **Copiar** o token.
   (Só o administrador vê essa parte.)
2. Entre em https://script.google.com com **a conta Google do e-mail que recebe o extrato do Inter**.
3. Clique **Novo projeto**, apague o conteúdo e cole todo o arquivo `integracao-email/Codigo.gs`.
4. No topo do código, preencha:
   - `SUPABASE_URL`: Supabase → Project Settings → API → Project URL
   - `SUPABASE_ANON_KEY`: a chave *anon/publishable* (a mesma do app)
   - `TOKEN`: o token copiado no passo 1
5. Salve (💾) e dê um nome ao projeto, por exemplo "Trufas - extrato".
6. No seletor de função (ao lado de "Executar"), escolha **testarConexao** e clique **Executar**.
   - Na primeira vez o Google pede autorização: *Revisar permissões* → escolha sua conta → *Avançado* →
     *Acessar Trufas - extrato (não seguro)* → *Permitir*. O aviso aparece porque o script é seu e não foi publicado; é normal.
   - O registro deve mostrar `Conexão OK: {"ok":true,"vazio":true}`. Se aparecer *Token inválido*, revise o token.
7. Escolha **importarExtratos** e clique **Executar** para importar agora os e-mails que já estão na caixa (últimos 60 dias).
8. Escolha **instalarGatilho** e clique **Executar**. Pronto: a partir daqui ele roda sozinho de hora em hora.

## No dia a dia
- Peça o extrato no app do Inter, para ser enviado por e-mail, quando quiser (por exemplo, todo dia).
  Em até 1 hora ele é importado e aparece um resumo no **chat geral**.
- Abra **Pendências** quando o app avisar. Para cada item: *Foi em dinheiro*, *Corrigir*, *Apagar* ou *Está certo*.
- E-mails importados ganham o marcador **trufas-importado** no Gmail. Se algum der erro, ganha **trufas-erro**:
  veja o motivo em script.google.com → *Execuções*.

## Primeira importação (histórico)
A planilha estava desatualizada (último lançamento em 15/10/2026). Para o app ficar completo:
1. No app do Inter, peça um extrato com período **de 01/07/2026 até hoje** e mande para o e-mail.
2. O robô importa e tudo que faltava desde 15/10 entra sozinho. O que já veio da planilha é reconhecido e não duplica.
3. Revise as pendências: são lançamentos da planilha que não bateram com o banco.

Linhas com data anterior a **01/07/2026** são ignoradas. Dá para mudar em Configurações ("Ignorar lançamentos antes de").

## Se algo não funcionar
- **"sem anexo .ofx"** no registro: o e-mail veio sem OFX (talvez o Inter mande só PDF quando você escolhe PDF no app).
  Ao pedir o extrato, escolha o formato OFX, ou "todos".
- **Anexo protegido por senha ou .zip com senha:** o Apps Script não consegue abrir. Me mande um exemplo para eu adaptar.
- **Nomes de clientes:** quando aparece um nome novo no PIX, o sistema cria o cliente. Se for alguém que já existe
  (por exemplo, o marido pagando pela esposa), coloque esse nome no cliente certo em "Outros nomes que aparecem no PIX".
  Os próximos pagamentos já caem no cliente certo. Para os que já entraram, abra o pagamento e troque o cliente.
  Depois desmarque "Cliente ativo" no cliente criado a mais.
