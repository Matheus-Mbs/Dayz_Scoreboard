#!/usr/bin/env bash
# Backfill de um intervalo de datas via DiscordChatExporter → killfeed.db.
# As duas datas são INCLUSIVAS. Dedup por message_id: pode rodar à vontade.
#
# Uso:  backfill.sh <inicio YYYY-MM-DD> <fim YYYY-MM-DD>
# Ex.:  backfill.sh 2026-03-01 2026-03-31
set -uo pipefail

if [ $# -lt 2 ]; then
  echo "uso: $0 <inicio YYYY-MM-DD> <fim YYYY-MM-DD>"
  echo "ex.: $0 2026-03-01 2026-03-31   (datas inclusivas)"
  exit 1
fi

INICIO="$1"; FIM="$2"
ENV_FILE=/root/killfeed-bot/.env
OUT=/root/killfeed-export
DB=/root/killfeed-bot/killfeed.db
IMPORTER=/root/killfeed-scoreboard/src/import.js

TOKEN=$(grep -E '^SELFBOT_TOKEN=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r"')
CHANNEL=$(grep -E '^KILLFEED_CHANNEL_ID=' "$ENV_FILE" | cut -d= -f2- | tr -d '\r"')
FIM_EXCL=$(date -d "$FIM +1 day" +%Y-%m-%d)   # --before é exclusivo → +1 dia p/ incluir o fim

mkdir -p "$OUT"
F="$OUT/backfill_${INICIO}_${FIM}.json"
rm -f "$F"

echo ">> exportando $INICIO → $FIM (inclusivo) do canal $CHANNEL…"
docker run --rm -v "$OUT:/out" tyrrrz/discordchatexporter:stable export \
  -t "$TOKEN" -c "$CHANNEL" --after "$INICIO" --before "$FIM_EXCL" -f Json -o "/out/$(basename "$F")"

if [ -f "$F" ]; then
  NODE_NO_WARNINGS=1 node --experimental-sqlite "$IMPORTER" "$F" --db "$DB"
  rm -f "$F"
else
  echo "nada exportado nesse intervalo"
fi
