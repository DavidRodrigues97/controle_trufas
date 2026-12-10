# 🍫 Controle de Trufas

App web instalável (PWA) para iPhone e Android que controla o financeiro das trufas:
fiado por cliente, recebimentos (PIX/dinheiro), gastos, transferências, **importação automática
do extrato do Inter que chega no e-mail**, distribuição entre os sócios e chat.

**Custo: R$ 0.** Banco, login, arquivos e chat no **Supabase (plano grátis)** e site na **Vercel (plano Hobby grátis)**.
A leitura dos comprovantes acontece no próprio celular (pdf.js + OCR tesseract.js), sem API paga.

## Pastas

| Pasta | O que tem |
|---|---|
| `app/` | O aplicativo (React + Vite + PWA) |
| `supabase/01_schema.sql` | Cria tabelas, cálculos (saldos), segurança e o bucket de arquivos |
| `supabase/02_importar_planilha.sql` | Histórico da planilha (gerado pelo script abaixo) |
| `supabase/03_extrato_automatico.sql` | Importação automática do extrato OFX, pendências e avisos no chat |
| `integracao-email/` | Robô do Gmail (Google Apps Script) que envia o extrato do Inter, e o guia de instalação |
| `scripts/importar-planilha.mjs` | Baixa a planilha do Google e gera o SQL de importação, conferindo os saldos |

## Instalação (uma vez, ~15 min)

### 1. Banco de dados (Supabase)
1. Crie uma conta em https://supabase.com e um projeto novo (região *South America (São Paulo)*).
2. Abra **SQL Editor → New query**, cole todo o conteúdo de `supabase/01_schema.sql` e clique **Run**.
3. Ainda no SQL Editor, cole `supabase/02_importar_planilha.sql` e clique **Run**.
   No final ele mostra os saldos das contas e de cada sócio, que devem ser iguais ao Resumo da planilha.
4. Cole e rode também `supabase/03_extrato_automatico.sql`.
5. Em **Authentication → Sign In / Providers → Email**, você pode desligar *Confirm email* se não quiser confirmar e-mail.
6. Em **Project Settings → API** copie a *Project URL* e a chave *anon / publishable*.

> O arquivo `02_importar_planilha.sql` tem dados reais e **não vai para o GitHub**. Para gerá-lo de novo:
> copie `scripts/planilha.config.exemplo.json` para `scripts/planilha.config.json`, preencha e rode `node scripts/importar-planilha.mjs`.

### 2. Rodar no computador (opcional)
```bash
cd app
cp .env.example .env      # cole a URL e a chave do passo 1.6
npm install
npm run dev
```

### 3. Publicar (Vercel)
1. Suba o projeto para o GitHub e importe na Vercel (https://vercel.com/new) com **Root Directory = `app`**,
   ou rode `npx vercel` dentro de `app/`.
2. Em *Settings → Environment Variables* adicione `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
3. No Supabase, em **Authentication → URL Configuration**, coloque o endereço da Vercel em *Site URL*.

### 4. Primeiro acesso
- **A primeira pessoa que criar conta vira administrador.** As próximas ficam "aguardando aprovação":
  aprove em **Mais → Configurações → Usuários**.
- Em **Configurações → Contas**, edite a conta **INTER** e preencha o **nome do titular** como aparece no PIX.
  É assim que o app sabe sozinho se um comprovante é entrada ou saída.
- Em **Configurações → Sócios**, vincule cada sócio ao login dele.

### 5. Robô do extrato no Gmail
Siga `integracao-email/COMO_INSTALAR.md` (uns 10 minutos, grátis).

### 6. Instalar no celular
- **iPhone (Safari):** abrir o site → botão Compartilhar → *Adicionar à Tela de Início*.
- **Android (Chrome):** abrir o site → menu ⋮ → *Instalar app*.
  No Android o app aparece na lista de **Compartilhar** do app do banco: compartilhe o comprovante direto para "Trufas".

## Como usar no dia a dia

- **Vendeu fiado?** Início → *＋ Venda fiado* (cliente, valor e, se quiser, a quantidade). O lançamento de vendas é opcional.
- **Recebeu?** Envie o comprovante em **📸 Comprovante**: o app lê valor, data e nome, acha o cliente e abre o lançamento já preenchido; é só confirmar.
  Dinheiro em espécie: *＋ Recebimento* com forma "Dinheiro".
  O mesmo comprovante não é lançado duas vezes (o app guarda o ID do PIX).
- **Gastou?** Comprovante → *Lançar gasto*, ou *＋ Gasto*. Se um sócio pagou do próprio bolso, escolha a conta dele:
  o app já registra o crédito para ele na distribuição (como era feito na planilha com valor negativo).
- **Fiado:** a aba **Fiado** mostra quem deve e quanto, com histórico e um botão para **cobrar no WhatsApp**.
- **Extrato do banco (automático):** peça o extrato do Inter por e-mail (pode ser todo dia). Em até 1 hora o robô importa:
  o que está no banco e falta no app é **lançado sozinho**: recebimento com o cliente reconhecido pelo nome do PIX,
  gasto, distribuição (PIX para sócio) ou transferência (depósito/saque). O que está no app (conta INTER) e não aparece
  no banco vira uma **pendência** para alguém explicar. Um resumo aparece no chat geral.
  Também dá para enviar um .ofx manualmente em **Mais → Extratos**.
- **Fim do mês:**
  1. Resolva as **Pendências** (o Início avisa quando há alguma).
  2. **Mais → Fechamento do mês**: resumo (recebido, gastos, lucro, % gastos) e a **sugestão de distribuição**.
     O modo "Igualar sócios" faz como a planilha: quem recebeu menos até hoje recebe mais. Pode ajustar os valores e registrar.
- **Chat:** grupo geral e conversas individuais, em tempo real, com envio de fotos/PDF.

## Observações
- **Extrato:** usamos só o anexo **.ofx**, que tem os dados estruturados. CSV e PDF são ignorados.
- **Histórico importado:** os 409 recebimentos da planilha entram como já conferidos e **não abatem fiado**
  (não havia vendas lançadas). O saldo devedor de cada cliente começa em zero e passa a valer a partir das vendas lançadas no app.
- Clientes com o nome digitado errado na planilha foram unidos, e a outra grafia
  ficou guardada como "nome PIX" do cliente.
- Os números de produção do Dashboard da planilha não foram importados: o app é focado no financeiro.
  A quantidade pode ser informada em cada venda.
- O Supabase grátis **pausa o projeto depois de 7 dias sem nenhum acesso**; é só entrar no painel e reativar. Com uso semanal isso não acontece.
- Limites do plano grátis (mais que suficientes aqui): 500 MB de banco e 1 GB de arquivos.
- O aviso de mensagem nova aparece com o app aberto ou em segundo plano. Notificação push com o app fechado exigiria um servidor de push: dá para adicionar depois.

## Desenvolvimento
```bash
cd app
npm test         # testes da leitura de comprovantes, extratos, conciliação e distribuição
npm run build
```
