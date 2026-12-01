# Ponte do WhatsApp da Kero (kero-whatsapp-bridge)

**Esta branch (`producao-20261201`) e a FONTE UNICA do codigo que roda em producao.**
Igual, byte a byte, ao que esta no Railway (servico `whatsapp-bridge`, deploy de 28/11/2026) e ao que estava no Cinza em `admin-kero\rw-ponte\deploy`.
Nao suba a partir de `master`, `production/whatsapp-bridge` nem de outras branches: estao desatualizadas e regridem a ponte.

## O que a ponte faz
- Fica conectada ao WhatsApp (Baileys) e **recebe todas as mensagens** de todas as conversas.
- Grava as mensagens no banco D1 (espelho `d1-mirror`) e a midia no R2 (`media-r2`).
- Resolve contatos de numero escondido (@lid) para o numero real (cerca de 15,6 mil mapeamentos).
- **Envia** mensagens, midia, Pix, reacoes, presenca ("digitando") e le/marca como lido, pelas rotas `/crm/*`.
- Fila de saida (`outbox-worker`) que le pedidos da fila do Cloudflare (ou Supabase) e envia.
- Rotas principais: `GET /health` (aberta), `/status`, `/qr`, `/crm/messages`, `/crm/inbox?since=&limit=`, `/crm/snapshot`, `/crm/group-info`, `/crm/os-arquivadas`, `/crm/maintenance/*`. As demais exigem o `API_SECRET`.

## Onde roda
- Railway, projeto `kero-whatsapp-crm`, servico `whatsapp-bridge`, ambiente `production`, regiao sfo, 1 replica.
- Volume `whatsapp-bridge-volume` (5 GB) montado em `/data/auth`: guarda a **sessao do WhatsApp**. NUNCA apagar nem recriar.
- Build: Dockerfile (node:24-alpine, `npm install --omit=dev`, copia `*.mjs`, `patches/`, `scripts/`). Healthcheck `GET /health` (60 s).
- O deploy atual e feito por **upload** (`railway up`), nao por commit do GitHub (o Railway nao mostra commit nos deploys de 28/11).

## Variaveis (so os NOMES; valores ficam no Railway, nunca no Git)
Veja `.env.example`. Obrigatorias para o servico funcionar: `API_SECRET`, `DATA_DIR`, `PORT`.
Ligam recursos: `CRM_D1_MIRROR`, `CRM_MEDIA_R2`, `WA_OUTBOX_ENABLED`, `CRM_NIGHTLY_MAINTENANCE`.
Seguranca: `CRM_ALLOW_DESTRUCTIVE_MAINTENANCE` (manter desligada), `WA_OUTBOX_ALLOWED_JIDS` (lista de quem pode receber envio).

## Como fazer deploy (so com ok do Victor; antes conferir no D1 que nao ha disparo ativo)
1. `git clone` desta branch numa pasta nova (`git clone -b producao-20261201 <repo>`).
2. Confira o `MANIFESTO-SHA256.txt` (`sha256sum -c MANIFESTO-SHA256.txt` dentro da pasta).
3. Rode os testes: `npm ci && npm run check && npm test`.
4. Deploy: `railway up --service whatsapp-bridge --detach` a partir da pasta (so os arquivos da ponte; **nao** inclua `.env`, `data/`, `auth*`).
5. Confira no Railway: deploy `SUCCESS`, healthcheck ok, log `[wa] connected successfully`.
6. Se a ponte reiniciar, mensagens que chegarem durante a queda podem ser re-sincronizadas pelo WhatsApp; a midia recente ainda e mantida em memoria ate o R2 (ver riscos).

## Como voltar (rollback)
- No Railway: abra o servico `whatsapp-bridge` > Deployments e use **Rollback** no deploy anterior que esteja marcado como possivel (`canRollback`). Deploy anterior ao atual: `8b146735-b7f0-44ee-85a1-010fe9398d95` (28/11 12:10 UTC).
- Ou: faca checkout de uma tag/commit anterior e `railway up` de novo.
- O volume `/data/auth` nao e afetado por deploy/rollback.

## Como descobrir a versao que esta no ar
- Railway > `whatsapp-bridge` > Deployments: o deploy `SUCCESS` mais recente e o que esta no ar (hoje `3631757d-bfbf-47d4-8e29-611363430721`, 28/11/2026 15:14 UTC).
- Compare o conteudo com este repositorio pelo `MANIFESTO-SHA256.txt`. A versao no `package.json` (1.0.0) **nao** muda a cada deploy; use o `CHANGELOG.md` e a tag.

## Arquivos
`server.mjs` (rotas e conexao WhatsApp), `crm-store.mjs` (armazenamento das mensagens), `d1-mirror.mjs`, `media-r2.mjs`, `outbox-worker.mjs`, `ai-engine.mjs`, `archive-state-reader.mjs`, `archived-*.mjs`, `auth-directory.mjs`, `pairing-safety.mjs`, `maintenance-permissions.mjs`, `patches/` (ajuste no Baileys), `scripts/fix-ack.mjs`, `test/`.

## Regras
- Nunca colocar segredos, sessao do WhatsApp (`auth*`, `creds*`), `.env` ou chaves no Git.
- Mudar a ponte em producao so com copia de seguranca do codigo atual e plano de volta (rollback acima).
