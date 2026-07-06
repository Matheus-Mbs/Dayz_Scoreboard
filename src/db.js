/**
 * Fonte de dados: lê o killfeed.db (SQLite) que o selfbot alimenta em tempo real
 * e produz o mesmo Map de Player que o aggregator/JSON produzia. Assim todo o
 * resto (ranking, busca, ficha, frontend) continua igual.
 *
 * Usa o módulo nativo node:sqlite (Node >= 22, flag --experimental-sqlite),
 * mantendo o projeto sem dependências externas de npm.
 *
 * Observação: nosso killfeed.db guarda só kills PvP (formato "apagou"), então
 * não há mortes PvE — deathsPve fica 0 e as mortes de cada player são as PvP.
 */

'use strict';

const { DatabaseSync } = require('node:sqlite');
const { Player } = require('./aggregator.js');

/**
 * Carrega o scoreboard a partir do banco. Opcionalmente filtra por intervalo
 * de tempo (epoch ms): { after, before }.
 */
function loadFromDatabase(dbPath, range = {}) {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout=5000');

    let sql = 'SELECT killer, victim, weapon, distance, ts FROM kills';
    const params = [];
    if (range.after != null && range.before != null) {
      sql += ' WHERE ts >= ? AND ts < ?';
      params.push(range.after, range.before);
    }
    const rows = db.prepare(sql).all(...params);

    const players = new Map();
    const get = (name) => {
      if (!players.has(name)) players.set(name, new Player(name));
      return players.get(name);
    };

    let minTs = null;
    let maxTs = null;
    const trackTs = (ts) => {
      if (minTs === null || ts < minTs) minTs = ts;
      if (maxTs === null || ts > maxTs) maxTs = ts;
    };
    for (const r of rows) {
      const weapon = r.weapon || 'Desconhecida';
      const distance = r.distance || null;
      get(r.killer).addKill(weapon, r.victim, distance);
      get(r.victim).addDeath(r.killer);
      trackTs(r.ts);
    }

    // Mortes PvE (sem killer): contam como morte do player.
    let pveSql = 'SELECT victim, ts FROM pve_deaths';
    if (range.after != null && range.before != null) pveSql += ' WHERE ts >= ? AND ts < ?';
    const pveRows = db.prepare(pveSql).all(...params);
    for (const r of pveRows) {
      get(r.victim).addDeath(null);
      trackTs(r.ts);
    }

    return {
      players,
      stats: {
        totalLines: rows.length + pveRows.length,
        kills: rows.length,
        deathsPve: pveRows.length,
        ignored: 0,
        unparsed: 0,
      },
      files: [],
      dateRange:
        minTs !== null
          ? { after: new Date(minTs).toISOString(), before: new Date(maxTs).toISOString() }
          : null,
      channels: ['killfeed ao vivo'],
    };
  } finally {
    db.close();
  }
}

module.exports = { loadFromDatabase };
