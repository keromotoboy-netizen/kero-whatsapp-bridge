# Changelog (producao)

## 2026-12-05 — refazer sessao principal
- Nova rota `POST /crm/app-state/reset-session` (confirm=REFAZER_SESSAO_PRINCIPAL): apaga so a sessao cifrada com o celular principal (numero e LID), abre outra e pede as chaves do app-state de novo (erro "Bad MAC" / "failed to find key"). Nao mexe em login nem dados.

## 2026-12-01 — fonte unica
- Nova branch `producao-20261201` (tag `ponte-prod-20261201`) = codigo em producao desde o deploy `3631757d` (28/11/2026 15:14 UTC), conferido por SHA-256 contra a pasta do Cinza (`admin-kero\rw-ponte\deploy`).
- Adicionados: `README.md`, `CHANGELOG.md`, `MANIFESTO-SHA256.txt`; `.env.example` e `.gitignore` reforcados. Nenhuma mudanca de codigo.

## 2026-11-28 (deploy 3631757d, 15:14 UTC)
- Ponte: texto legivel para botao/template/ligacao e pedido de reenvio de mensagem que nao abriu (commit 2e6bdf4: `crm-store.mjs`, `server.mjs`).

## 2026-11-28 (deploy 8b146735, 12:10 UTC)
- Codigo real em producao + lid sob demanda (mapa @lid -> numero), rota `/crm/inbox`, log limpo (commit 52dcdae).

## Antes
- 2026-11-16: `master` (PR #45 cartao de contato) — **desatualizada** em relacao a producao.
