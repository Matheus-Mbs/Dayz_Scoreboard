# SKYLINE 3PP · Scoreboard

Dashboard web do killfeed da **SKYLINE BRASIL 3PP** (DayZ): ranking, busca de
players, armas preferidas, K/D, nêmesis e vítimas.

> **Este é um dos dois consumidores de um sistema maior.** Este repo só cuida
> do frontend/backend web. Ingestão de dados, bot de Discord e infraestrutura
> da VPS estão documentados no repo irmão — leia o
> [`README.md` do killfeed-bot](../killfeed-bot/README.md) (ou peça pro
> Claude, que tem esse contexto) **antes** de mexer em produção.

Ao vivo em: **https://scoreboard.nexusbrs.com**

> **Visual escuro com raios** — temática de tempestade combinando com a identidade da guild.

```
┌─────────────────────────────────────────────────────────────┐
│  KILLFEED · SCOREBOARD                                       │
│                                                               │
│  [stats]  kills · mortes · jogadores · maior matador          │
│  [datas]  HOJE · ONTEM · SEMANA ANTERIOR · TUDO · custom       │
│  [busca]  digite qualquer parte do nome...                    │
│                                                               │
│  #01  SK | P R O F I L E ' Z      425   194   2.19   ...      │
│  #02  ! ferreyra.nx               200    79   2.53   ...      │
│  #03  SK | Jovem Idoso            199   121   1.64   ...      │
│  ...                                                          │
└─────────────────────────────────────────────────────────────┘
```

## De onde vêm os dados

**Não é mais** baseado em você exportar e colocar JSON em `data/` manualmente
(esse fluxo existiu numa versão inicial e foi substituído). Hoje:

1. Um **cron na VPS** roda o [DiscordChatExporter](https://github.com/Tyrrrz/DiscordChatExporter)
   a cada 30 min (`scripts/dce-sync.sh`) e importa o resultado num SQLite
   compartilhado (`killfeed.db`) via `src/import.js`.
2. Este servidor (`src/server.js`) **lê esse SQLite direto** (`src/db.js`,
   usando `node:sqlite` nativo — sem dependência de driver externo) e serve a
   dashboard.
3. Quando você escolhe um período sem dado no banco, a própria dashboard
   oferece o botão **⬇ PUXAR DO DISCORD**, que dispara
   `scripts/backfill.sh` no servidor (protegido por token — ver seção
   Backfill sob demanda).

A pasta `data/` e o fluxo de "cole o JSON aqui" descritos em versões antigas
deste README **não se aplicam mais** ao ambiente de produção. `src/aggregator.js`
e `src/parser.js` continuam sendo o núcleo de parsing/agregação (reaproveitado
tanto pelo servidor quanto pelo `import.js`), só a *fonte* dos dados mudou de
arquivo pra banco.

## Rodando localmente (dev)

Precisa de acesso ao mesmo `killfeed.db` que a VPS usa (ou uma cópia local
pra testar). Node 22+ é necessário (usa `node:sqlite`, experimental).

```bash
npm install          # opcional — sem dependências externas
DB_PATH=/caminho/para/killfeed.db PORT=3000 node --experimental-sqlite src/server.js
```

Abra `http://localhost:3000`. Variáveis de ambiente aceitas por `src/server.js`:

| Variável | Padrão | Uso |
|---|---|---|
| `DB_PATH` | `/root/killfeed-bot/killfeed.db` | Caminho do SQLite |
| `PORT` | `3000` | Porta HTTP |
| `RELOAD_MS` | `60000` | TTL do cache de agregação por período (ms) |
| `BACKFILL_TOKEN` | *(vazio)* | Se vazio, o endpoint de backfill sob demanda fica desabilitado (`503`) |

## Deploy (produção)

Roda na VPS como serviço systemd `killfeed-scoreboard.service`, atrás de um
Caddy (Docker) que publica `https://scoreboard.nexusbrs.com` com HTTPS
automático. Fluxo de mudança:

```bash
# 1. editar localmente, depois validar sintaxe
node --check src/server.js

# 2. copiar pro mesmo caminho na VPS (ajuste chave/usuário/host)
scp -i ~/.ssh/SUA_CHAVE src/server.js USUARIO@SEU_SERVIDOR:/root/killfeed-scoreboard/src/server.js

# 3. reiniciar o serviço
ssh -i ~/.ssh/SUA_CHAVE USUARIO@SEU_SERVIDOR "systemctl restart killfeed-scoreboard.service"

# 4. conferir (a raiz devolve 200 com o HTML da dashboard)
curl -I https://SEU_DOMINIO/
```

Detalhes de systemd, Caddy, cron e `.env` compartilhado estão no
[README do killfeed-bot](../killfeed-bot/README.md) — esse é o documento
"contexto completo do sistema", este aqui é só sobre a dashboard em si.

## Funcionalidades

### Filtro de período

Botões de atalho **HOJE / ONTEM / SEMANA ANTERIOR / TUDO** + campos de data
customizados. Todo o resto da página (stats, ranking, busca, ficha de player)
respeita o período selecionado.

### Backfill sob demanda

Se o período escolhido não tem dado no banco, aparece o botão
**⬇ PUXAR DO DISCORD**. Ao clicar, pede um **token** (guardado no
`localStorage` do navegador após a primeira vez) e dispara
`scripts/backfill.sh` no servidor, mostrando um spinner até terminar.
Protegido por: token obrigatório (`x-backfill-token`), cooldown de 10 min por
período repetido, e limite de 12 execuções/hora — a dashboard é pública, sem
login, então essas travas evitam abuso do endpoint.

### Busca de jogador

- Digite qualquer parte do nome
- **Ignora acentos** — `antolio` encontra `.AN*TOLIO`
- **Ignora espaços entre letras** — `profile` encontra `SK | P R O F I L E ' Z`
- Teclas: `↑` `↓` navegam, `Enter` abre a ficha, `Esc` fecha

### Ficha de Combate (ao clicar num jogador)

- **KPIs grandes:** Kills, Deaths, K/D, Kill mais longe (em metros)
- **Armas mais usadas** (top 10, com barra de proporção)
- **Nêmesis** — os 10 jogadores que mais mataram ele
- **Vítimas preferidas** — os 10 jogadores que ele mais matou
- Clique no nome de um rival/vítima pra abrir a ficha dele (navegação cruzada)

### Scoreboard

- Tabs: Top 30 / Top 100 / Top 500 / Todos
- Destaque especial pro #1 (dourado) e #2-#3 (branco)
- Desempate (igual ao bot de Discord): mais kills → maior K/D → nicks
  começados com `#` primeiro → nome

### Atualizar sem reiniciar

Botão **↻ ATUALIZAR** força recarregar do banco (o cache normal já expira
sozinho a cada `RELOAD_MS`, padrão 60s).

---

## Estrutura do projeto

```
skyline-scoreboard/
│
├── src/
│   ├── parser.js       ← interpreta cada linha do killfeed (PvP + PvE)
│   ├── aggregator.js    ← agrega mensagens já parseadas em ranking de players
│   ├── db.js            ← lê killfeed.db (node:sqlite) e monta o estado do período
│   ├── import.js        ← importa export JSON do DCE pro killfeed.db (dedup)
│   └── server.js        ← servidor HTTP + API + cache por período + backfill sob demanda
│
├── scripts/
│   ├── dce-sync.sh       ← rodado pelo cron a cada 30 min (janela recente)
│   └── backfill.sh       ← puxa um intervalo de datas específico (manual ou via API)
│
├── public/               ← frontend (HTML/CSS/JS puro, sem framework)
│   ├── index.html
│   ├── style.css         ← tema dark com raios
│   └── app.js
│
├── data/                 ← histórico de uma versão antiga (export manual); não usado em produção
├── package.json
└── README.md
```

### API REST

| Rota | Método | Retorno |
|---|---|---|
| `/api/overview?inicio=&fim=` | GET | Stats gerais + líderes do período (datas opcionais, `YYYY-MM-DD`) |
| `/api/top?limit=N&inicio=&fim=` | GET | Top N do ranking no período |
| `/api/search?q=NOME&inicio=&fim=` | GET | Até 12 jogadores casando com a busca, no período |
| `/api/player?name=NOME&inicio=&fim=` | GET | Ficha completa do jogador no período |
| `/api/reload?inicio=&fim=` | POST | Limpa o cache e recarrega o período do banco |
| `/api/backfill?inicio=&fim=` | POST | Dispara `backfill.sh` (requer header `x-backfill-token`) |

Sem `inicio`/`fim`, os endpoints consideram todo o histórico do banco.

### Formatos reconhecidos pelo parser

| Tipo de linha | Classificação |
|---|---|
| `Killer apagou Vitima - Arma - Xm.` | Kill PvP + arma + distância |
| `Killer apagou Vitima - Arma.` | Kill PvP + arma |
| `Killer apagou Vitima.` | Kill PvP sem arma |
| `Vitima atropelado por Killer com Arma.` | Kill PvP (veículo) |
| `Vitima explodido por Killer com Arma.` | Kill PvP (explosivo) |
| `Player caiu pra fome.` / `caiu pra sede.` | Morte PVE (só morte) |
| `Player perdeu para Zumbis.` | Morte PVE (só morte) |
| `Player caçado por Lobo.` / `Urso-pardo.` | Morte PVE (só morte) |
| `Arma Derrubou Player.` | Morte PVE (só morte) |
| `/Del apagou ...` | Ignorado (comando admin) |

Mortes PVE contam como morte do jogador, mas não geram kill para ninguém.

---

## Solução de problemas

### A dashboard mostra "Sem dados no período"
Normal se o período escolhido realmente não tem kill registrada, ou se ainda
não foi feito backfill daquele intervalo. Use o botão **⬇ PUXAR DO DISCORD**
(exige token) ou rode `scripts/backfill.sh <inicio> <fim>` direto na VPS.

### Mudei o código mas a dashboard não reflete
Local: reinicie o processo Node. Produção: `systemctl restart
killfeed-scoreboard.service` na VPS (edições locais não sobem sozinhas).

### Erro relacionado a `node:sqlite`
Precisa de **Node 22+** rodando com a flag `--experimental-sqlite` (já
configurada no `ExecStart` do systemd em produção).

---

Ajustes de visual (cores, fontes, layout) ficam em `public/style.css`.
