#!/usr/bin/env node
/**
 * Importador de exports do DiscordChatExporter (JSON) para o killfeed.db.
 *
 * Faz parse com o parser rico (kills PvP + mortes PvE) e insere com dedup por
 * message_id (INSERT OR IGNORE) — pode rodar quantas vezes quiser, em qualquer
 * intervalo de datas, sem duplicar. Serve tanto pra sincronização periódica
 * quanto pra backfill de datas antigas.
 *
 * Uso:
 *   node import.js <arquivo.json | pasta> [<mais...>] [--db /caminho/killfeed.db]
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { parseKillLine } = require('./parser.js');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kills (
  message_id INTEGER PRIMARY KEY, ts INTEGER NOT NULL,
  killer TEXT NOT NULL, victim TEXT NOT NULL, weapon TEXT, distance INTEGER);
CREATE INDEX IF NOT EXISTS idx_kills_ts ON kills(ts);
CREATE INDEX IF NOT EXISTS idx_kills_killer_ts ON kills(killer, ts);
CREATE INDEX IF NOT EXISTS idx_kills_victim_ts ON kills(victim, ts);
CREATE TABLE IF NOT EXISTS pve_deaths (
  message_id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, victim TEXT NOT NULL, cause TEXT);
CREATE INDEX IF NOT EXISTS idx_pve_victim_ts ON pve_deaths(victim, ts);
CREATE INDEX IF NOT EXISTS idx_pve_ts ON pve_deaths(ts);
`;

function collectFiles(target) {
  const st = fs.statSync(target);
  if (st.isDirectory()) {
    return fs
      .readdirSync(target)
      .filter((f) => f.toLowerCase().endsWith('.json'))
      .map((f) => path.join(target, f));
  }
  return [target];
}

function main() {
  const args = process.argv.slice(2);
  let dbPath = process.env.DB_PATH || '/root/killfeed-bot/killfeed.db';
  const targets = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--db') dbPath = args[++i];
    else targets.push(args[i]);
  }
  if (!targets.length) {
    console.error('uso: node import.js <arquivo|pasta> [--db /caminho/killfeed.db]');
    process.exit(1);
  }

  let files = [];
  for (const t of targets) files = files.concat(collectFiles(t));

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA busy_timeout=5000');
  db.exec(SCHEMA);

  const insKill = db.prepare(
    'INSERT OR IGNORE INTO kills(message_id,ts,killer,victim,weapon,distance) VALUES(?,?,?,?,?,?)'
  );
  const insPve = db.prepare(
    'INSERT OR IGNORE INTO pve_deaths(message_id,ts,victim,cause) VALUES(?,?,?,?)'
  );

  let msgs = 0, kills = 0, pve = 0, ignored = 0, unparsed = 0;
  db.exec('BEGIN');
  try {
    for (const fp of files) {
      const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const messages = Array.isArray(data.messages) ? data.messages : [];
      for (const msg of messages) {
        msgs++;
        const mid = BigInt(msg.id);
        const ts = Date.parse(msg.timestamp);
        let handled = false;
        for (const emb of msg.embeds || []) {
          if (!emb.description) continue;
          const parsed = parseKillLine(emb.description);
          if (!parsed) continue;
          if (parsed.type === 'ignore') { ignored++; handled = true; break; }
          if (parsed.type === 'death_pve') {
            if (insPve.run(mid, ts, parsed.victim, parsed.cause || null).changes > 0) pve++;
            handled = true; break;
          }
          if (parsed.type === 'kill') {
            if (insKill.run(mid, ts, parsed.killer, parsed.victim, parsed.weapon || null,
                parsed.distance || null).changes > 0) kills++;
            handled = true; break;
          }
        }
        if (!handled) unparsed++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  db.close();

  console.log(
    `import: ${files.length} arquivo(s) · ${msgs} msgs · +${kills} kills · +${pve} PvE` +
    ` · ${ignored} ignoradas · ${unparsed} sem-match`
  );
}

main();
