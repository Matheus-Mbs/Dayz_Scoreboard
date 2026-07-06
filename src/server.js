#!/usr/bin/env node
/**
 * Servidor do Scoreboard SKYLINE 3PP.
 *
 * - Lê as kills/mortes do killfeed.db (SQLite alimentado pelo import.js/DCE)
 * - Sobe servidor HTTP em http://localhost:PORT (padrão 3000)
 * - Serve o frontend estático de ./public
 * - Expõe API REST em /api/* (com filtro por data e backfill sob demanda)
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('node:child_process');

const { buildRanking } = require('./aggregator.js');
const { loadFromDatabase } = require('./db.js');
const { normalize } = require('./parser.js');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DB_PATH = process.env.DB_PATH || '/root/killfeed-bot/killfeed.db';
const RELOAD_MS = parseInt(process.env.RELOAD_MS || '60000', 10);

// ────────────────────────────────────────────────────────────────────────────
// Carrega + indexa
// ────────────────────────────────────────────────────────────────────────────

const TZ_OFFSET = process.env.TZ_OFFSET || '-03:00'; // America/Sao_Paulo (sem DST)
const CACHE_TTL = RELOAD_MS > 0 ? RELOAD_MS : 60000;
const stateCache = new Map(); // key -> { state, builtAt }

// `state` aponta para o estado do intervalo do request atual. Como os handlers
// da API são síncronos e não há await entre a atribuição e o uso, isso é seguro.
let state = null;

function buildState(range) {
  const loaded = loadFromDatabase(DB_PATH, range || {});
  const { sorted, rankByName } = buildRanking(loaded.players);
  const mostKills = sorted[0] && sorted[0].kills > 0 ? sorted[0] : null;
  const mostDeaths = [...loaded.players.values()]
    .sort((a, b) => b.deaths - a.deaths)[0] || null;
  const searchIndex = [...loaded.players.values()].map((p) => ({
    name: p.name,
    norm: normalize(p.name),
    normNoSpace: normalize(p.name).replace(/\s+/g, ''),
    kills: p.kills,
    deaths: p.deaths,
  }));
  return {
    ...loaded, sorted, rankByName, mostKills, mostDeaths, searchIndex,
    loadedAt: new Date().toISOString(),
  };
}

/** Estado agregado para um intervalo (ou null = tudo), com cache e TTL. */
function stateFor(range) {
  const key = range ? `${range.after}:${range.before}` : 'all';
  const hit = stateCache.get(key);
  if (hit && Date.now() - hit.builtAt < CACHE_TTL) return hit.state;
  const st = buildState(range);
  stateCache.set(key, { state: st, builtAt: Date.now() });
  if (stateCache.size > 32) {
    let oldK = null, oldAt = Infinity;
    for (const [k, v] of stateCache) if (v.builtAt < oldAt) { oldAt = v.builtAt; oldK = k; }
    if (oldK) stateCache.delete(oldK);
  }
  return st;
}

// ── Datas / fuso ──────────────────────────────────────────────────────────
function todaySP() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}
function dayStartMs(dateStr) {
  return new Date(`${dateStr}T00:00:00.000${TZ_OFFSET}`).getTime();
}
/** Lê inicio/fim (YYYY-MM-DD) da URL → { after, before } em ms, ou null (tudo). */
function parseRange(url) {
  let inicio = url.searchParams.get('inicio');
  let fim = url.searchParams.get('fim');
  if (!inicio && !fim) return null;
  const today = todaySP();
  let a = inicio || today;
  let b = fim || today;
  if (a > b) { const t = a; a = b; b = t; }
  return { after: dayStartMs(a), before: dayStartMs(b) + 24 * 60 * 60 * 1000 };
}

// ── Backfill sob demanda (dispara o DCE via backfill.sh) ────────────────────
const BACKFILL_SH = path.join(ROOT, 'backfill.sh');
const BACKFILL_TOKEN = process.env.BACKFILL_TOKEN || ''; // vazio = backfill desabilitado
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
let backfillRunning = false;
const backfillCooldown = new Map(); // "inicio:fim" -> timestamp
let backfillTimes = [];             // p/ limite por hora

function backfillAllowed() {
  const now = Date.now();
  backfillTimes = backfillTimes.filter((t) => now - t < 3600 * 1000);
  return backfillTimes.length < 12; // máx 12/hora
}

function runBackfill(inicio, fim) {
  return new Promise((resolve, reject) => {
    execFile(
      '/bin/bash', [BACKFILL_SH, inicio, fim],
      { timeout: 180000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(((stderr || err.message) || '').slice(0, 400)));
        resolve((stdout || '').trim());
      }
    );
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Serializadores
// ────────────────────────────────────────────────────────────────────────────

function kdNumber(p) {
  if (p.deaths === 0) return p.kills === 0 ? 0 : null; // null = infinito
  return Number((p.kills / p.deaths).toFixed(3));
}

function summarizePlayer(p) {
  return {
    rank: state.rankByName.get(p.name) || null,
    name: p.name,
    kills: p.kills,
    deaths: p.deaths,
    kd: kdNumber(p),
    favoriteWeapon: p.favoriteWeapon,
  };
}

function detailPlayer(p) {
  const topWeapons = [...p.weapons.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));
  const topVictims = [...p.victims.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));
  const nemesis = [...p.killedBy.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  return {
    ...summarizePlayer(p),
    longestKillMeters: p.longestKill || null,
    totalWeapons: p.weapons.size,
    totalUniqueVictims: p.victims.size,
    topWeapons,
    topVictims,
    nemesis,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// API handlers
// ────────────────────────────────────────────────────────────────────────────

function apiOverview() {
  return {
    loadedAt: state.loadedAt,
    channels: state.channels,
    dateRange: state.dateRange,
    files: state.files.map((f) => ({
      file: f.file,
      messages: f.messages || 0,
      kills: f.kills || 0,
      dateRange: f.dateRange || null,
      error: f.error || null,
    })),
    stats: { ...state.stats, players: state.players.size },
    leaders: {
      mostKills: state.mostKills ? detailPlayer(state.mostKills) : null,
      mostDeaths: state.mostDeaths && state.mostDeaths.deaths > 0
        ? detailPlayer(state.mostDeaths)
        : null,
    },
  };
}

function apiTop(limitRaw) {
  const n = Math.max(1, Math.min(5000, parseInt(limitRaw, 10) || 30));
  return state.sorted
    .filter((p) => p.kills > 0)
    .slice(0, n)
    .map(summarizePlayer);
}

function apiSearch(q, limit = 12) {
  const nq = normalize(q);
  if (!nq) return [];
  const nqNoSpace = nq.replace(/\s+/g, '');
  const hits = [];
  const seen = new Set();

  for (const entry of state.searchIndex) {
    let score;
    let idx = entry.norm.indexOf(nq);
    if (idx >= 0) {
      score = idx;
    } else if (nqNoSpace.length >= 2) {
      idx = entry.normNoSpace.indexOf(nqNoSpace);
      if (idx >= 0) score = 1000 + idx;
      else continue;
    } else {
      continue;
    }
    if (seen.has(entry.name)) continue;
    seen.add(entry.name);
    hits.push({ entry, score });
  }

  hits.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    return b.entry.kills - a.entry.kills;
  });
  return hits.slice(0, limit).map((h) => summarizePlayer(state.players.get(h.entry.name)));
}

function apiPlayer(name) {
  const p = state.players.get(name);
  if (!p) return null;
  return detailPlayer(p);
}

// ────────────────────────────────────────────────────────────────────────────
// Static files
// ────────────────────────────────────────────────────────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.ico':  'image/x-icon',
  '.woff2':'font/woff2',
};

function serveStatic(req, res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  // anti path-traversal
  const safe = path.normalize(rel).replace(/^(\.\.[\\/])+/g, '');
  const full = path.join(PUBLIC_DIR, safe);
  if (!full.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, { error: 'not_found' });
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(full).pipe(res);
  });
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

// ────────────────────────────────────────────────────────────────────────────
// Server
// ────────────────────────────────────────────────────────────────────────────

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = url.pathname;

    if (p.startsWith('/api/')) {
      if (p === '/api/reload' && req.method === 'POST') {
        stateCache.clear();
        state = stateFor(parseRange(url));
        return send(res, 200, { ok: true, players: state.players.size, kills: state.stats.kills });
      }
      if (p === '/api/backfill' && req.method === 'POST') {
        if (!BACKFILL_TOKEN) return send(res, 503, { error: 'backfill_desabilitado' });
        const token = req.headers['x-backfill-token'] || url.searchParams.get('token') || '';
        if (token !== BACKFILL_TOKEN) return send(res, 401, { error: 'token_invalido' });
        const inicio = url.searchParams.get('inicio');
        const fim = url.searchParams.get('fim');
        if (!DATE_RE.test(inicio || '') || !DATE_RE.test(fim || '')) {
          return send(res, 400, { error: 'datas_invalidas' });
        }
        if (backfillRunning) return send(res, 429, { error: 'em_andamento' });
        const key = `${inicio}:${fim}`;
        if (Date.now() - (backfillCooldown.get(key) || 0) < 10 * 60 * 1000) {
          return send(res, 429, { error: 'cooldown' });
        }
        if (!backfillAllowed()) return send(res, 429, { error: 'limite_horario' });
        backfillRunning = true;
        backfillTimes.push(Date.now());
        runBackfill(inicio, fim)
          .then((log) => {
            backfillCooldown.set(key, Date.now());
            stateCache.clear();
            send(res, 200, { ok: true, log });
          })
          .catch((e) => send(res, 500, { error: 'falhou', msg: e.message }))
          .finally(() => { backfillRunning = false; });
        return;
      }
      // Seleciona o estado do intervalo pedido (inicio/fim) para este request.
      state = stateFor(parseRange(url));
      if (p === '/api/overview') return send(res, 200, apiOverview());
      if (p === '/api/top')      return send(res, 200, apiTop(url.searchParams.get('limit')));
      if (p === '/api/search')   return send(res, 200, apiSearch(url.searchParams.get('q') || ''));
      if (p === '/api/player') {
        const name = url.searchParams.get('name') || '';
        const data = apiPlayer(name);
        return data ? send(res, 200, data) : send(res, 404, { error: 'player_not_found' });
      }
      return send(res, 404, { error: 'not_found' });
    }

    serveStatic(req, res, p);
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'internal_error', message: err.message });
  }
});

// Aquece o estado "tudo" no boot (dados frescos vêm do cache com TTL de RELOAD_MS).
state = stateFor(null);
console.log(
  `📥 killfeed.db → ${state.stats.kills} kills · ${state.players.size} jogadores` +
  (state.dateRange ? ` · ${state.dateRange.after.slice(0, 10)} → ${state.dateRange.before.slice(0, 10)}` : '')
);

const PORT = parseInt(process.env.PORT || '3000', 10);
server.listen(PORT, () => {
  console.log(`🚀 http://localhost:${PORT} · DB=${DB_PATH} · cacheTTL ${CACHE_TTL}ms`);
});
