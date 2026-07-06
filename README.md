# SKYLINE 3PP · Scoreboard

Dashboard web que transforma o **killfeed** de um servidor de DayZ (o feed de
mortes postado no Discord) em um scoreboard interativo: ranking de kills, busca
de jogadores, K/D, armas favoritas, nêmesis, vítimas e filtro por período.

🔗 **Demo:** https://scoreboard.nexusbrs.com

![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)
![Sem dependências](https://img.shields.io/badge/deps-0-brightgreen)
![Licença](https://img.shields.io/badge/license-MIT-blue)

---

## ✨ Funcionalidades

- 🏆 **Ranking** de kills com desempate por K/D
- 🔎 **Busca de jogador** que ignora acentos e espaços entre letras
  (`profile` acha `SK | P R O F I L E ' Z`)
- 📊 **Ficha de combate** por jogador: armas mais usadas, nêmesis (quem mais o
  matou), vítimas preferidas e kill mais longa
- 📅 **Filtro por período**: Hoje · Ontem · Semana anterior · Tudo · intervalo custom
- 💀 Conta mortes **PvP e PvE** (fome, sede, zumbi, atropelamento)
- ⬇️ **Backfill sob demanda**: se o período escolhido não tem dado no banco, a
  dashboard puxa direto do Discord (protegido por token)
- ⚡ **Zero dependências npm** — Node puro no backend, JS/CSS vanilla no frontend

---

## 🧩 Como funciona

O killfeed do servidor de jogo é postado num canal do Discord. Uma ferramenta de
export ([DiscordChatExporter](https://github.com/Tyrrrz/DiscordChatExporter))
lê esse canal, um importador faz o parse das linhas e grava tudo num banco
**SQLite**. A dashboard lê esse banco e serve a interface.

```
Discord (canal killfeed)
   │  DiscordChatExporter (export JSON)
   ▼
scripts/import.js  →  killfeed.db (SQLite)  ←  src/server.js  →  navegador
   (parse PvP+PvE)      (fonte de verdade)      (API + frontend)
```

Duas responsabilidades separadas:

- **Ingestão** (`scripts/`): `dce-sync.sh` (periódico, via cron) e
  `backfill.sh <inicio> <fim>` (intervalos específicos) exportam do Discord e
  importam no SQLite com dedup por `message_id` — rodar duas vezes nunca duplica.
- **Aplicação** (`src/server.js`): servidor HTTP que expõe a API REST e serve o
  frontend estático. Lê o SQLite direto via `node:sqlite` nativo.

---

## 🛠️ Stack

- **Node.js 22+** — usa o módulo nativo `node:sqlite` (sem driver externo de banco)
- **Frontend** — HTML/CSS/JS vanilla, sem framework
- **SQLite** — armazenamento
- **Produção** — `systemd` (serviço) + [Caddy](https://caddyserver.com) (reverse
  proxy com HTTPS automático)
- **Ingestão** — DiscordChatExporter (via Docker)

---

## 🚀 Rodando localmente

**Pré-requisitos:** Node.js **22 ou superior** (o `node:sqlite` é experimental e
exige a flag `--experimental-sqlite`) e um arquivo `killfeed.db` (gere via
[ingestão](#-ingestão-de-dados) ou aponte para um existente).

```bash
git clone https://github.com/SEU_USUARIO/skyline-scoreboard.git
cd skyline-scoreboard

# aponte para o seu banco e rode
DB_PATH=./killfeed.db PORT=3000 node --experimental-sqlite src/server.js
```

Ou, com os scripts do `package.json` (que já incluem a flag):

```bash
npm start        # produção
npm run dev      # com --watch (reinicia ao salvar)
```

Abra **http://localhost:3000**.

---

## ⚙️ Configuração

Variáveis de ambiente lidas por `src/server.js` (veja `.env.example`):

| Variável | Padrão | Descrição |
|---|---|---|
| `DB_PATH` | `/root/killfeed-bot/killfeed.db` | Caminho do SQLite |
| `PORT` | `3000` | Porta HTTP |
| `RELOAD_MS` | `60000` | TTL do cache de agregação por período (ms) |
| `BACKFILL_TOKEN` | *(vazio)* | Token exigido no backfill sob demanda. Vazio = endpoint desabilitado |

---

## 📡 API

Todos os endpoints aceitam `inicio` e `fim` opcionais (`YYYY-MM-DD`); sem eles,
consideram todo o histórico.

| Rota | Método | Retorno |
|---|---|---|
| `/api/overview` | GET | Estatísticas gerais e líderes do período |
| `/api/top?limit=N` | GET | Top N do ranking |
| `/api/search?q=NOME` | GET | Jogadores que casam com a busca |
| `/api/player?name=NOME` | GET | Ficha completa do jogador |
| `/api/reload` | POST | Limpa o cache e recarrega do banco |
| `/api/backfill?inicio=&fim=` | POST | Dispara `backfill.sh` (requer header `x-backfill-token`) |

---

## 🔄 Ingestão de dados

Os scripts em `scripts/` populam o `killfeed.db`. Precisam de **Docker**, um
**token do Discord** e o **ID do canal** de killfeed (lidos de um `.env`).

```bash
# sincroniza a última janela de horas (ideal para cron)
./scripts/dce-sync.sh

# importa um intervalo específico (datas inclusivas)
./scripts/backfill.sh 2026-03-01 2026-03-31
```

> ⚠️ Se a fonte usar o token de uma **conta de usuário** (em vez de um bot),
> saiba que isso viola os Termos de Serviço do Discord. Use por sua conta e risco.

---

## 📁 Estrutura

```
skyline-scoreboard/
├── src/
│   ├── server.js       # servidor HTTP + API + cache por período + backfill
│   ├── db.js           # leitura do SQLite (node:sqlite) → estado do período
│   ├── aggregator.js   # classe Player + montagem do ranking
│   ├── parser.js       # interpreta cada linha do killfeed (PvP + PvE)
│   └── import.js       # importa export do DiscordChatExporter → SQLite
├── scripts/
│   ├── dce-sync.sh     # sincronização periódica
│   └── backfill.sh     # backfill de um intervalo
├── public/             # frontend (index.html, style.css, app.js)
└── package.json
```

---

## 🎯 Adaptando para outro servidor

O parser (`src/parser.js`) entende o formato do mod de killfeed usado no
**SKYLINE 3PP** (DayZ). Para usar com outro servidor, ajuste as expressões do
parser ao seu formato. Formatos reconhecidos hoje:

| Linha | Classificação |
|---|---|
| `Killer apagou Vitima - Arma - Xm.` | Kill PvP (com arma e distância) |
| `Vitima atropelado/explodido por Killer com Arma.` | Kill PvP (veículo/explosivo) |
| `Player caiu pra fome/sede.` · `perdeu para Zumbis.` · `caçado por Lobo.` | Morte PvE |
| `/Del apagou ...` | Ignorado (comando admin) |

Mortes PvE contam como morte do jogador, mas não geram kill para ninguém.

---

## 🤝 Projeto companheiro

Este é o painel web. Um **bot de Discord** (slash commands de ranking e
scoreboard diário automático) lê o mesmo `killfeed.db` e vive em repositório
separado.

---

## 📜 Licença

[MIT](LICENSE)
