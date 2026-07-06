/**
 * Agregação do scoreboard: a classe Player acumula as estatísticas de cada
 * jogador (kills, mortes, armas, nêmesis, vítimas) e buildRanking as ordena.
 */

'use strict';

class Player {
  constructor(name) {
    this.name = name;
    this.kills = 0;
    this.deaths = 0;
    this.weapons = new Map();   // arma → nº de kills com ela
    this.killedBy = new Map();  // killer → vezes que morreu para ele
    this.victims = new Map();   // vítima → vezes que matou ela
    this.longestKill = 0;
  }

  addKill(weapon, victim, distance) {
    this.kills += 1;
    this.weapons.set(weapon, (this.weapons.get(weapon) || 0) + 1);
    this.victims.set(victim, (this.victims.get(victim) || 0) + 1);
    if (distance && distance > this.longestKill) this.longestKill = distance;
  }

  addDeath(killer) {
    this.deaths += 1;
    if (killer) this.killedBy.set(killer, (this.killedBy.get(killer) || 0) + 1);
  }

  get favoriteWeapon() {
    if (this.weapons.size === 0) return { name: '—', count: 0 };
    let best = null;
    for (const [w, c] of this.weapons) {
      if (!best || c > best.count) best = { name: w, count: c };
    }
    return best;
  }

  get kd() {
    if (this.deaths === 0) return this.kills === 0 ? 0 : Infinity;
    return this.kills / this.deaths;
  }
}

/**
 * Dado o Map de players, retorna lista ordenada com rank atribuído.
 * Desempate (igual ao bot): mais kills → maior K/D → nicks com '#' primeiro →
 * nome. O K/D usa deaths=1 quando não há mortes (mesma semântica do bot).
 */
function buildRanking(players) {
  const kdv = (p) => (p.deaths === 0 ? p.kills : p.kills / p.deaths);
  const sorted = [...players.values()].sort((a, b) => {
    if (b.kills !== a.kills) return b.kills - a.kills;
    const ka = kdv(a), kb = kdv(b);
    if (ka !== kb) return kb - ka;
    const ah = a.name.startsWith('#') ? 0 : 1;
    const bh = b.name.startsWith('#') ? 0 : 1;
    if (ah !== bh) return ah - bh;
    return a.name.localeCompare(b.name);
  });

  const rankByName = new Map();
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    rankByName.set(p.name, p.kills > 0 ? i + 1 : null);
  }
  return { sorted, rankByName };
}

module.exports = { Player, buildRanking };
