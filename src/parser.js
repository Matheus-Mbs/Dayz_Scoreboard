/**
 * Parser de linhas de killfeed do mod KillFeed (servidor DayZ SKYLINE 3PP).
 *
 * Cada mensagem do bot no Discord chega como uma "description" de embed
 * seguindo um de vários formatos. Esta função classifica a linha em:
 *   - 'kill'       → um player (killer) eliminou outro (victim), PvP
 *   - 'death_pve'  → morte sem killer atribuído (fome, sede, zumbi, animal, armadilha)
 *   - 'ignore'     → comando administrativo ou linha irrelevante
 */

'use strict';

function parseKillLine(rawDesc) {
  if (!rawDesc) return null;
  const desc = rawDesc.replace(/\s+/g, ' ').trim();

  // ── Descartar: comandos administrativos "/Del apagou ..."
  if (/^\/Del\s+apagou\b/i.test(desc)) return { type: 'ignore' };

  // ── Mortes PVE sem killer atribuído
  let m = desc.match(/^(.+?)\s+caiu\s+pra\s+(?:fome|sede)\.?$/i);
  if (m) return { type: 'death_pve', victim: m[1].trim(), cause: 'Ambiente' };

  m = desc.match(/^(.+?)\s+perdeu\s+para\s+Zumbis\.?$/i);
  if (m) return { type: 'death_pve', victim: m[1].trim(), cause: 'Zumbis' };

  m = desc.match(/^(.+?)\s+Derrubou\s+(.+?)\.?$/);
  if (m) return { type: 'death_pve', victim: m[2].trim(), cause: m[1].trim() };

  m = desc.match(/^(.+?)\s+caçado\s+por\s+(.+?)\.?$/i);
  if (m) return { type: 'death_pve', victim: m[1].trim(), cause: m[2].trim() };

  // ── Atropelamento/explosão: "<vitima> atropelado por <killer> com <arma>."
  m = desc.match(/^(.+?)\s+(atropelado|explodido)\s+por\s+(.+?)\s+com\s+(.+?)\.?$/i);
  if (m) {
    const [, victim, tipo, killer, weaponRaw] = m;
    return {
      type: 'kill',
      killer: killer.trim(),
      victim: victim.trim(),
      weapon: normalizeWeapon(weaponRaw, tipo),
      distance: null,
    };
  }

  // ── Kill padrão com "apagou"
  if (desc.includes(' apagou ')) {
    const idx = desc.indexOf(' apagou ');
    const killer = desc.slice(0, idx).trim();
    let rest = desc.slice(idx + ' apagou '.length).trim();
    if (rest.endsWith('.')) rest = rest.slice(0, -1);

    const parts = rest.split(' - ');
    let victim, weapon = null, distance = null;

    if (parts.length >= 3 && /^\d+m$/i.test(parts[parts.length - 1])) {
      distance = parseInt(parts[parts.length - 1], 10);
      weapon = parts[parts.length - 2].trim();
      victim = parts.slice(0, parts.length - 2).join(' - ').trim();
    } else if (parts.length >= 2) {
      weapon = parts[parts.length - 1].trim();
      victim = parts.slice(0, parts.length - 1).join(' - ').trim();
    } else {
      victim = rest.trim();
    }

    if (!killer || !victim) return null;

    return {
      type: 'kill',
      killer,
      victim,
      weapon: normalizeWeapon(weapon),
      distance,
    };
  }

  return null;
}

function normalizeWeapon(weapon, killType) {
  if (!weapon) return killType === 'atropelado' ? 'Veículo' : 'Desconhecida';
  const w = String(weapon).trim();
  if (!w) return 'Desconhecida';
  if (w === '%WeaponName%') {
    return killType === 'atropelado' ? 'Veículo' : 'Desconhecida';
  }
  if (w === '%KillerInfo%') return 'Desconhecida';
  return w;
}

/**
 * Normaliza string para busca: lowercase, sem acento, espaços colapsados.
 */
function normalize(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeNoSpace(s) {
  return normalize(s).replace(/\s+/g, '');
}

module.exports = { parseKillLine, normalizeWeapon, normalize, normalizeNoSpace };
