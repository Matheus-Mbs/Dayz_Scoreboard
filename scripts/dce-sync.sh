#!/usr/bin/env bash
# Sincroniza o killfeed via DiscordChatExporter (Docker) → killfeed.db.
# Exporta as últimas horas e importa com dedup por message_id. Feito pra cron.
set -euo pipefail

ENV_FILE=/root/killfeed-bot/.env
OUT=/root/killfeed-export
DB=/root/killfeed-bot/killfeed.db
IMPORTER=/root/killfeed-scoreboard/src/import.js
WINDOW_HOURS="${WINDOW_HOURS:-4}"   # janela exportada (sobreposição é tolerada)

TOKEN=$(grep -E '^SELFBOT_TOKEN=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r"')
CHANNEL=$(grep -E '^KILLFEED_CHANNEL_ID=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r"')

if [ -z "$TOKEN" ] || [ -z "$CHANNEL" ]; then
  echo "$(date '+%F %T') ERRO: SELFBOT_TOKEN/KILLFEED_CHANNEL_ID ausentes em $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$OUT"
rm -f "$OUT"/*.json

AFTER=$(date -u -d "${WINDOW_HOURS} hours ago" '+%Y-%m-%d %H:%M')
echo "$(date '+%F %T') export --after '$AFTER' (canal $CHANNEL)"

docker run --rm -v "$OUT:/out" tyrrrz/discordchatexporter:stable export \
  -t "$TOKEN" -c "$CHANNEL" --after "$AFTER" -f Json -o "/out/kf.json" \
  >/dev/null 2>&1 || { echo "$(date '+%F %T') ERRO no DCE" >&2; exit 1; }

if ls "$OUT"/*.json >/dev/null 2>&1; then
  NODE_NO_WARNINGS=1 node --experimental-sqlite "$IMPORTER" "$OUT" --db "$DB"
  rm -f "$OUT"/*.json
else
  echo "$(date '+%F %T') nada exportado"
fi
