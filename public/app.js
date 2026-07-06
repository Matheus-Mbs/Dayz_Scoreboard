/* SKYLINE 3PP · Scoreboard — frontend
 * Vanilla JS. Sem frameworks. */

(() => {
  'use strict';

  // ─── Helpers ─────────────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'onclick') node.addEventListener('click', v);
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k === 'style') node.setAttribute('style', v);
      else node.setAttribute(k, v);
    }
    for (const c of children) {
      if (c == null || c === false) continue;
      node.appendChild(typeof c === 'string' || typeof c === 'number'
        ? document.createTextNode(String(c))
        : c);
    }
    return node;
  };

  const fmtNum = (n) => new Intl.NumberFormat('pt-BR').format(n);
  const fmtKd  = (kd) => (kd === null ? '∞' : kd.toFixed(2));
  const fmtDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch { return iso.slice(0, 10); }
  };

  // ─── Filtro por data ──────────────────────────────────────────────────────
  let currentRange = { inicio: null, fim: null };

  // "hoje" no fuso de São Paulo (YYYY-MM-DD)
  const spToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const addDays = (dateStr, n) => {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.toLocaleDateString('en-CA');
  };
  function rangeParams(extra = {}) {
    const p = new URLSearchParams(extra);
    if (currentRange.inicio) p.set('inicio', currentRange.inicio);
    if (currentRange.fim) p.set('fim', currentRange.fim);
    return p.toString();
  }
  function refreshView() {
    loadOverview();
    const active = document.querySelector('.tabs button[data-limit].active');
    loadBoard(active ? active.dataset.limit : 30);
  }
  function applyRange(inicio, fim) {
    currentRange = { inicio: inicio || null, fim: fim || null };
    $('#date-inicio').value = inicio || '';
    $('#date-fim').value = fim || '';
    refreshView();
  }

  $('#quick-ranges').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-range]');
    if (!btn) return;
    document.querySelectorAll('#quick-ranges button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const t = spToday();
    if (btn.dataset.range === 'today') applyRange(t, t);
    else if (btn.dataset.range === 'yesterday') { const y = addDays(t, -1); applyRange(y, y); }
    else if (btn.dataset.range === 'lastweek') applyRange(addDays(t, -7), addDays(t, -1));
    else applyRange(null, null); // tudo
  });

  $('#apply-range').addEventListener('click', () => {
    const i = $('#date-inicio').value || null;
    const f = $('#date-fim').value || null;
    if (!i && !f) return;
    document.querySelectorAll('#quick-ranges button').forEach((b) => b.classList.remove('active'));
    currentRange = { inicio: i, fim: f };
    refreshView();
  });

  // ─── Backfill sob demanda (protegido por token) ────────────────────────────
  function backfillToken(force) {
    let t = localStorage.getItem('bf_token') || '';
    if (!t || force) {
      t = (window.prompt('Token de backfill:') || '').trim();
      if (t) localStorage.setItem('bf_token', t);
    }
    return t;
  }

  const BF_ERRORS = {
    em_andamento: 'Já tem um backfill rodando — aguarde terminar.',
    cooldown: 'Esse período foi puxado há pouco. Tente de novo em alguns minutos.',
    limite_horario: 'Limite de backfills por hora atingido.',
    backfill_desabilitado: 'Backfill não está habilitado no servidor.',
    datas_invalidas: 'Datas inválidas.',
  };

  async function triggerBackfill() {
    const inicio = currentRange.inicio || currentRange.fim;
    const fim = currentRange.fim || currentRange.inicio;
    if (!inicio) return;
    const token = backfillToken(false);
    if (!token) return;

    const container = $('#board-rows');
    container.innerHTML = '';
    container.appendChild(el('div', { class: 'empty-state loading' },
      el('div', { class: 'spinner' }),
      el('div', {}, 'Puxando do Discord (DCE)… pode levar até ~1 min.'),
    ));

    try {
      const r = await fetch('/api/backfill?' + new URLSearchParams({ inicio, fim }), {
        method: 'POST',
        headers: { 'x-backfill-token': token },
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401) {
        localStorage.removeItem('bf_token');
        container.innerHTML = '<div class="empty-state">Token inválido. Clique em PUXAR de novo para tentar outro.</div>';
        return;
      }
      if (!r.ok) {
        container.innerHTML = '<div class="empty-state">' +
          (BF_ERRORS[d.error] || ('Não deu pra puxar: ' + (d.msg || d.error || 'erro'))) + '</div>';
        return;
      }
      refreshView(); // dados novos já entraram no banco
    } catch (err) {
      console.error('backfill', err);
      container.innerHTML = '<div class="empty-state">Erro ao puxar do Discord.</div>';
    }
  }

  // ─── Overview ────────────────────────────────────────────────────────────
  async function loadOverview() {
    try {
      const r = await fetch('/api/overview?' + rangeParams());
      const d = await r.json();

      // Período + canal
      if (d.dateRange) {
        const after = fmtDate(d.dateRange.after);
        const before = fmtDate(d.dateRange.before);
        $('#period').innerHTML =
          '<strong>' + after + '</strong> → <strong>' + before + '</strong>' +
          (d.channels && d.channels.length ? '<br/>' + d.channels.join(' · ') : '') +
          (d.files && d.files.length ? '<br/><span style="color:var(--text-dim)">' + d.files.length + ' arquivo(s) · ' + fmtNum(d.stats.totalLines) + ' linhas</span>' : '');
      } else {
        $('#period').textContent = 'Sem dados no período';
      }

      // Strip de stats
      const strip = $('#stats-strip');
      strip.innerHTML = '';

      if (!d.stats.kills) {
        strip.appendChild(el('div', { class: 'stat' },
          el('div', { class: 'label' }, 'Aguardando dados'),
          el('div', { class: 'value' }, '—'),
          el('div', { class: 'sub' }, 'aguardando kills do killfeed'),
        ));
        return d;
      }

      const items = [
        { label: 'Kills PvP', value: fmtNum(d.stats.kills), cls: 'accent' },
        { label: 'Mortes PVE', value: fmtNum(d.stats.deathsPve), cls: 'blood' },
        { label: 'Jogadores',  value: fmtNum(d.stats.players), cls: '' },
        {
          label: 'Maior Matador',
          value: d.leaders.mostKills ? fmtNum(d.leaders.mostKills.kills) : '—',
          sub: d.leaders.mostKills ? d.leaders.mostKills.name : '',
          cls: 'accent',
        },
        {
          label: 'Mais Morto',
          value: d.leaders.mostDeaths ? fmtNum(d.leaders.mostDeaths.deaths) : '—',
          sub: d.leaders.mostDeaths ? d.leaders.mostDeaths.name : '',
          cls: 'blood',
        },
      ];

      for (const it of items) {
        const stat = el('div', { class: 'stat' },
          el('div', { class: 'label' }, it.label),
          el('div', { class: 'value ' + (it.cls || '') }, it.value),
          it.sub ? el('div', { class: 'sub' }, it.sub) : null,
        );
        strip.appendChild(stat);
      }

      return d;
    } catch (err) {
      console.error('loadOverview', err);
      $('#period').textContent = 'Erro ao carregar';
    }
  }

  // ─── Scoreboard ──────────────────────────────────────────────────────────
  async function loadBoard(limit) {
    const container = $('#board-rows');
    container.innerHTML = '<div class="empty-state">Carregando…</div>';
    try {
      const r = await fetch('/api/top?' + rangeParams({ limit }));
      const list = await r.json();
      container.innerHTML = '';

      if (!list.length) {
        container.innerHTML = '';
        const wrap = el('div', { class: 'empty-state' });
        if (currentRange.inicio || currentRange.fim) {
          wrap.appendChild(el('div', {}, 'Nenhum dado desse período no banco.'));
          wrap.appendChild(el('button', { class: 'backfill-btn', onclick: () => triggerBackfill() },
            '⬇ PUXAR DO DISCORD'));
        } else {
          wrap.appendChild(el('div', {}, 'Nenhuma kill registrada ainda.'));
        }
        container.appendChild(wrap);
        return;
      }

      for (const p of list) {
        const cls = 'board-row' + (p.rank === 1 ? ' top-1' : p.rank <= 3 ? ' top-3' : '');
        const row = el('div', { class: cls, onclick: () => openPlayer(p.name) });
        row.appendChild(el('div', { class: 'rank' }, String(p.rank).padStart(2, '0')));
        row.appendChild(el('div', { class: 'name' }, p.name));
        row.appendChild(el('div', { class: 'num kills' }, fmtNum(p.kills)));
        row.appendChild(el('div', { class: 'num deaths' }, fmtNum(p.deaths)));
        row.appendChild(el('div', { class: 'num kd' }, fmtKd(p.kd)));

        const wc = el('div', { class: 'weapon' });
        const wb = el('b'); wb.textContent = p.favoriteWeapon.name;
        wc.appendChild(wb);
        wc.appendChild(document.createTextNode(' · ' + p.favoriteWeapon.count));
        row.appendChild(wc);

        container.appendChild(row);
      }
    } catch (err) {
      console.error('loadBoard', err);
      container.innerHTML = '<div class="empty-state">Erro ao carregar ranking.</div>';
    }
  }

  // ─── Tabs ────────────────────────────────────────────────────────────────
  $('#tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-limit]');
    if (!btn) return;
    document.querySelectorAll('.tabs button[data-limit]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    loadBoard(btn.dataset.limit);
  });

  // ─── Reload ──────────────────────────────────────────────────────────────
  $('#reload-btn').addEventListener('click', async () => {
    const btn = $('#reload-btn');
    btn.classList.add('spinning');
    btn.textContent = '↻ RECARREGANDO…';
    try {
      const r = await fetch('/api/reload?' + rangeParams(), { method: 'POST' });
      if (!r.ok) throw new Error('reload failed');
      await loadOverview();
      const active = document.querySelector('.tabs button[data-limit].active');
      await loadBoard(active ? active.dataset.limit : 30);
      btn.textContent = '✓ ATUALIZADO';
      setTimeout(() => { btn.textContent = '↻ ATUALIZAR'; btn.classList.remove('spinning'); }, 1400);
    } catch (err) {
      console.error(err);
      btn.textContent = '✗ ERRO';
      setTimeout(() => { btn.textContent = '↻ ATUALIZAR'; btn.classList.remove('spinning'); }, 2000);
    }
  });

  // ─── Busca ───────────────────────────────────────────────────────────────
  let searchTimeout;
  let activeIdx = -1;
  let currentHits = [];
  const input = $('#search');
  const suggBox = $('#suggestions');

  input.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    const q = input.value.trim();
    if (!q) { suggBox.classList.remove('open'); return; }
    searchTimeout = setTimeout(() => runSearch(q), 110);
  });

  input.addEventListener('keydown', (e) => {
    const open = suggBox.classList.contains('open');
    if (!open && e.key !== 'Enter') return;

    if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = activeIdx >= 0 ? currentHits[activeIdx] : currentHits[0];
      if (chosen) openPlayer(chosen.name);
    } else if (e.key === 'Escape') {
      suggBox.classList.remove('open');
      input.blur();
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-shell')) suggBox.classList.remove('open');
  });

  function moveActive(dir) {
    const items = suggBox.querySelectorAll('.item');
    if (!items.length) return;
    activeIdx = (activeIdx + dir + items.length) % items.length;
    items.forEach((it, i) => it.classList.toggle('active', i === activeIdx));
    items[activeIdx].scrollIntoView({ block: 'nearest' });
  }

  async function runSearch(q) {
    try {
      const r = await fetch('/api/search?' + rangeParams({ q }));
      const hits = await r.json();
      currentHits = hits;
      activeIdx = -1;
      suggBox.innerHTML = '';

      if (!hits.length) {
        suggBox.appendChild(el('div', { class: 'empty' }, 'Nenhum jogador encontrado para "' + q + '"'));
      } else {
        for (const h of hits) {
          const rankTxt = h.rank ? '#' + h.rank : '—';
          const rankCls = 'rank' + (h.rank === 1 ? ' top' : '');
          const item = el('div', { class: 'item', onclick: () => openPlayer(h.name) });
          item.appendChild(el('div', { class: rankCls }, rankTxt));
          item.appendChild(el('div', { class: 'name' }, h.name));

          const mini = el('div', { class: 'mini' });
          const b = el('b'); b.textContent = fmtNum(h.kills);
          mini.appendChild(b);
          mini.appendChild(document.createTextNode('K · ' + fmtNum(h.deaths) + 'D'));
          item.appendChild(mini);

          item.appendChild(el('div', { class: 'kd-chip' }, fmtKd(h.kd)));
          suggBox.appendChild(item);
        }
      }
      suggBox.classList.add('open');
    } catch (err) {
      console.error('search', err);
    }
  }

  // ─── Modal de Ficha ──────────────────────────────────────────────────────
  const modal = $('#modal');
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('open')) closeModal();
  });

  function closeModal() {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = '';
    document.body.style.overflow = '';
  }

  async function openPlayer(name) {
    suggBox.classList.remove('open');
    input.blur();
    try {
      const r = await fetch('/api/player?' + rangeParams({ name }));
      if (!r.ok) return;
      const p = await r.json();
      renderModal(p);
    } catch (err) { console.error('openPlayer', err); }
  }

  function renderModal(p) {
    const rankTxt = p.rank ? '#' + p.rank : 'S/R';
    const rankCls = 'rank-badge' + (p.rank === 1 ? ' gold' : '') + (p.rank ? '' : ' no-rank');

    const rankBadge = el('div', { class: rankCls },
      el('small', {}, 'RANK'),
      rankTxt,
    );

    const head = el('div', { class: 'modal-head' },
      rankBadge,
      el('div', { style: 'min-width: 0;' },
        el('div', { class: 'subtitle' }, 'FICHA DE COMBATE'),
        el('h2', { class: 'name' }, p.name),
      ),
      el('button', { class: 'close', onclick: closeModal, 'aria-label': 'Fechar' }, '×'),
    );

    // KPIs
    const kpis = el('div', { class: 'kpis' });
    const addKpi = (label, value, cls) => {
      kpis.appendChild(el('div', { class: 'kpi' },
        el('div', { class: 'label' }, label),
        el('div', { class: 'value ' + cls }, value),
      ));
    };
    addKpi('KILLS', fmtNum(p.kills), 'kills');
    addKpi('DEATHS', fmtNum(p.deaths), 'deaths');
    addKpi('K/D', fmtKd(p.kd), 'kd');

    const longVal = p.longestKillMeters
      ? (() => {
          const v = el('div', { class: 'value long' });
          v.appendChild(document.createTextNode(p.longestKillMeters));
          const s = el('small'); s.textContent = ' m';
          v.appendChild(s);
          return v;
        })()
      : el('div', { class: 'value long' }, '—');
    kpis.appendChild(el('div', { class: 'kpi' },
      el('div', { class: 'label' }, 'KILL + LONGE'),
      longVal,
    ));

    // Seções
    const makeSection = (title, items, emptyMsg, nameClickable = false) => {
      const sec = el('div', { class: 'modal-section' });
      sec.appendChild(el('h3', {}, title));
      if (!items.length) {
        sec.appendChild(el('div', { class: 'empty-inline' }, emptyMsg));
      } else {
        const max = Math.max(...items.map((i) => i.count));
        const ul = el('ul', {});
        for (const it of items) {
          const li = el('li', {});

          const nameEl = el('div', { class: 'item-name' }, it.name);
          if (nameClickable) {
            nameEl.style.cursor = 'pointer';
            nameEl.addEventListener('click', (e) => { e.stopPropagation(); openPlayer(it.name); });
            nameEl.title = 'Ver ficha de ' + it.name;
          }
          li.appendChild(nameEl);

          const bar = el('div', { class: 'bar' });
          const span = el('span', { style: 'width:' + (100 * it.count / max).toFixed(1) + '%' });
          bar.appendChild(span);
          li.appendChild(bar);

          li.appendChild(el('div', { class: 'count' }, fmtNum(it.count)));
          ul.appendChild(li);
        }
        sec.appendChild(ul);
      }
      return sec;
    };

    const sections = el('div', { class: 'modal-sections' },
      makeSection('ARMAS MAIS USADAS', p.topWeapons, 'Sem kills registradas.'),
      makeSection('NÊMESIS · QUEM MAIS O MATOU', p.nemesis, 'Nunca foi morto em PvP.', true),
      makeSection('VÍTIMAS PREFERIDAS', p.topVictims, 'Sem kills registradas.', true),
    );

    const foot = el('div', { class: 'modal-foot' },
      el('span', {}, 'ARMAS DIFERENTES · ', el('b', {}, fmtNum(p.totalWeapons))),
      el('span', {}, 'VÍTIMAS ÚNICAS · ', el('b', {}, fmtNum(p.totalUniqueVictims))),
      el('span', {}, 'CLIQUE NOS NOMES PARA NAVEGAR'),
    );

    const box = el('div', { class: 'modal' }, head, kpis, sections, foot);
    modal.innerHTML = '';
    modal.appendChild(box);
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  // ─── Init ────────────────────────────────────────────────────────────────
  loadOverview();
  loadBoard(30);
})();
