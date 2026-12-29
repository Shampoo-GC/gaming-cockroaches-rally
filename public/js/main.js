/* Screens, lobby, HUD and the animation loop. */
(() => {
  const $ = id => document.getElementById(id);
  let room = null;            // latest online room state
  let local = null;           // offline match
  let playing = false, mode = '2v2', picked = -1, acc = 0, last = 0, shownScore = '', overShown = false, leaveArmed = 0;
  let names = ['P1', 'P2', 'P3', 'P4'], chars = [0, 1, 2, 3], teams = ['Team A', 'Team B'], map = 'classic';
  const pref = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };

  function show(id) {
    for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id;
    playing = id === 'game';
    Input.active = playing;
    if (playing) fit();
  }
  const fit = () => Render.resize(local ? local.match.mode : room.mode, local ? map : room.map);
  const portrait = c => `/img/char-${Sim.CHARS[c][0]}.jpg`;
  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /* ---------- map picker ---------- */
  function buildMaps(box, choose) {
    box.replaceChildren(...Sim.MAPS.map(([id, title]) => {
      const b = el('button'), c = el('canvas');
      b.type = 'button'; b.dataset.map = id; b.append(c, el('span', '', title));
      b.onclick = () => choose(id);
      Render.thumbnail(c, id);
      return b;
    }));
  }
  function markMaps(box, id, enabled) {
    for (const b of box.children) {
      b.classList.toggle('on', b.dataset.map === id);
      b.setAttribute('aria-pressed', b.dataset.map === id);
      b.disabled = !enabled;
    }
  }
  function setMap(id) {
    map = Sim.MAPS.some(m => m[0] === id) ? id : 'classic';
    pref('gcr-map', map); markMaps($('homeMaps'), map, true);
  }
  const chip = (i, text) => {
    const e = document.createElement('span'); e.className = 'chip'; e.style.color = Render.COLORS[i]; e.textContent = text; return e;
  };

  function setMode(m) {
    mode = m; pref('gcr-mode', m);
    for (const b of $('homeMode').children) b.classList.toggle('on', b.dataset.mode === m);
    $('preview').replaceChildren(...Sim.ACTIVE[m].map(i => chip(i, `Team ${i < 2 ? 'A' : 'B'} · ${Sim.CHARS[m === '1v1' && i === 2 ? 2 : i][1]}`)));
  }
  const myName = () => { const n = $('name').value.trim(); pref('gcr-name', n); return n; };

  /* ---------- offline ---------- */
  function startLocal(two) {
    const bots = [true, true, true, true];
    bots[0] = false; if (two) bots[2] = false;
    const cfg = { mode, level: +$('level').value, goal: +$('goal').value, powerups: $('powerups').checked, bots };
    local = { cfg, two, match: Sim.createMatch(cfg), latch: [0, 0] };
    chars = Sim.resolveChars([0, null, 2, null]);
    names = [myName() || 'P1', `Bot ${Sim.CHARS[chars[1]][1]}`, two ? 'P2' : `Bot ${Sim.CHARS[chars[2]][1]}`, `Bot ${Sim.CHARS[chars[3]][1]}`];
    teams = ['A', 'B'].map(x => Sim.cleanName($('oTeam' + x).value, 'Team ' + x, 18));
    beginMatch('OFFLINE');
  }
  function beginMatch(badge) {
    overShown = false; shownScore = ''; acc = 0;
    if (!local) Net.clear();
    $('over').hidden = true;
    $('hudA').textContent = teams[0]; $('hudB').textContent = teams[1];
    $('roomBadge').textContent = badge;
    $('ping').textContent = '';
    const m = local ? local.match.mode : room.mode;
    $('setHelp').hidden = m !== '2v2';
    $('p2Help').hidden = !(local ? local.two : room.you.length > 1);
    $('back').textContent = local ? 'Menu' : room.host ? 'Lobby' : 'Leave';
    document.activeElement.blur();
    show('game');
  }
  function goHome(note = '') {
    Net.leave(); room = local = null; picked = -1;
    history.replaceState(null, '', '/');
    $('homeNote').textContent = note;
    show('home');
  }

  /* ---------- lobby ---------- */
  function renderLobby() {
    const r = room;
    $('lobbyCode').textContent = r.code;
    const link = r.links.radmin || r.links.lan[0] || `${location.origin}/?room=${r.code}`;
    $('link').value = link;
    $('shareLabel').textContent = r.links.radmin ? 'Radmin VPN link' : 'Share link';
    $('shareHint').textContent = r.links.radmin ? 'Friends must be on your Radmin VPN network.'
      : 'Radmin VPN was not detected on the host PC. This link only works on the same LAN.';
    for (const b of $('lobbyMode').children) { b.classList.toggle('on', b.dataset.mode === r.mode); b.disabled = !r.host; }
    for (const [box, slots] of [[$('teamA'), [0, 1]], [$('teamB'), [2, 3]]]) {
      box.replaceChildren(...slots.filter(i => r.slots[i].kind !== 'off').map(i => {
        const s = r.slots[i], b = el('button', 'slot' + (r.you.includes(i) ? ' mine' : '') + (picked === i ? ' picked' : ''));
        b.style.setProperty('--c', Render.COLORS[i]);
        const face = el('img'); face.src = portrait(s.char); face.alt = Sim.CHARS[s.char][1];
        const text = el('div');
        const pos = r.mode === '2v2' ? (i % 2 ? 'front' : 'back') : 'singles';
        const status = s.kind === 'bot' ? 'bot, click to take' : s.kind === 'away' ? 'reconnecting' : r.you.includes(i) ? 'you' : 'ready';
        text.append(el('b', '', s.kind === 'bot' ? `Bot ${Sim.CHARS[s.char][1]}` : s.name), el('span', '', `${Sim.CHARS[s.char][1]} · ${pos} · ${status}`));
        b.append(face, text);
        b.onclick = () => pickSlot(i);
        return b;
      }));
    }
    for (const [i, id] of [[0, 'teamNameA'], [1, 'teamNameB']]) {
      const input = $(id), mine = r.host || r.you.some(s => Sim.teamOf(s) === i);
      input.disabled = !mine;
      if (document.activeElement !== input) input.value = r.teams[i] === (i ? 'Team B' : 'Team A') ? '' : r.teams[i];
    }
    markMaps($('lobbyMaps'), r.map, r.host);
    $('mapHint').textContent = r.host ? '' : '(host picks)';
    $('char').textContent = 'Change character';
    $('char2').hidden = r.you.length < 2;
    $('slotHint').textContent = r.host ? 'Click two slots to swap them. Empty slots play as bots.' : 'Click a bot slot to move there.';
    $('lLevel').value = r.level; $('lGoal').value = r.goal; $('lPowerups').checked = r.powerups;
    for (const id of ['lLevel', 'lGoal', 'lPowerups']) $(id).disabled = !r.host;
    $('local2').textContent = r.you.length > 1 ? 'Remove keyboard player 2' : 'Add keyboard player 2';
    $('start').disabled = !r.host;
    $('start').textContent = r.host ? 'Start match' : 'Waiting for host';
    $('lobbyNote').textContent = r.notice || '';
  }
  function pickSlot(i) {
    if (!room.host) return Net.send({ t: 'move', slot: i });
    if (picked < 0) picked = i;
    else { if (picked !== i) Net.send({ t: 'swap', slot: picked, other: i }); picked = -1; }
    renderLobby();
  }

  Net.handlers = {
    welcome(m) { history.replaceState(null, '', '/?room=' + m.code); },
    room(r) {
      const was = room && room.phase;
      room = r; local = null; teams = r.teams;
      chars = r.slots.map((s, i) => (s.kind === 'off' ? i : s.char));
      names = r.slots.map((s, i) => (s.kind === 'human' ? s.name : s.kind === 'away' ? `${s.name} (bot)` : `Bot ${Sim.CHARS[chars[i]][1]}`));
      if (r.phase === 'lobby') { renderLobby(); if ($('lobby').hidden) show('lobby'); return; }
      if (!playing || (r.phase === 'match' && was !== 'match')) beginMatch('ROOM ' + r.code);
      $('back').textContent = r.host ? 'Lobby' : 'Leave';
      if (!$('over').hidden) setOverButtons();
      if (r.notice) flash(r.notice);
    },
    over(m) { showOver(m.score, m.stats, m.mvp); },
    notice(m) { $('lobbyNote').textContent = m.text; },
    error(m) { goHome(m.text); },
    reconnecting() { flash('Connection lost. Rejoining…', 4000); $('lobbyNote').textContent = 'Connection lost. Rejoining…'; },
    lost() { goHome('Lost the connection to the host.'); }
  };

  /* ---------- HUD ---------- */
  let note = '', noteUntil = 0;
  function flash(text, ms = 2500) { note = text; noteUntil = performance.now() + ms; }
  function banner(view) {
    if (performance.now() < noteUntil) return note;
    if (!view) return 'Waiting for the server…';
    if (view.state === 'serve') {
      const mine = local ? view.server === 0 || (local.two && view.server === 2) : room.you.includes(view.server);
      return mine ? 'Your serve: hold and release Hit' : `${names[view.server]} serves`;
    }
    if (view.state === 'point') return `Point: ${teams[view.pointTeam]}`;
    return '';
  }
  function updateScore(score) {
    const key = score.join(':');
    if (key === shownScore) return;
    [$('sA'), $('sB')].forEach((el, i) => {
      if (el.textContent !== String(score[i])) { el.textContent = score[i]; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    });
    shownScore = key;
  }
  function setOverButtons() {
    const host = !!local || room.host;
    $('rematch').disabled = !host;
    $('rematch').textContent = host ? 'Rematch' : 'Host picks rematch';
    $('toLobby').textContent = host ? 'Back to Lobby' : 'Leave room';
  }
  const CROWN = '<svg viewBox="0 0 64 44" aria-hidden="true"><path d="M6 38 2 10l17 13L32 3l13 20 17-13-4 28z" fill="#ffc83d" stroke="#fff0b0" stroke-width="2"/><rect x="6" y="38" width="52" height="5" rx="2" fill="#e89a12"/><circle cx="32" cy="28" r="4" fill="#4db8ff"/></svg>';
  /* Badges go to whoever leads a category (ties share it). */
  function awards(stats, active, i) {
    return [['points', 'Closer'], ['smashes', 'Smasher'], ['saves', 'Wall'], ['touches', 'Engine']]
      .filter(([k]) => stats.players[i][k] > 0 && stats.players[i][k] === Math.max(...active.map(j => stats.players[j][k])))
      .map(([, label]) => label);
  }
  function card(i, stats, active, best) {
    const s = stats.players[i], c = el('div', 'pcard'), img = el('img'), dl = el('dl');
    img.src = portrait(chars[i]); img.alt = Sim.CHARS[chars[i]][1];
    for (const [label, v] of [['Pts', s.points], ['Smash', s.smashes], ['Saves', s.saves], ['Hits', s.touches]]) {
      const cell = el('div'); cell.append(el('dt', '', label), el('dd', '', v)); dl.append(cell);
    }
    if (i === best) c.append(el('span', 'tag', 'MVP'));
    c.append(img, el('b', '', names[i]), el('small', '', Sim.CHARS[chars[i]][1]), dl,
      ...awards(stats, active, i).map(a => el('span', 'award', a)));
    return c;
  }
  function showOver(score, stats, best) {
    if (overShown) return;
    overShown = true;
    const mode = local ? local.match.mode : room.mode, active = Sim.ACTIVE[mode];
    const w = score[0] > score[1] ? 0 : 1;
    const mine = local ? (local.two ? [0, 1] : [0]) : room.you.map(Sim.teamOf);
    const won = mine.includes(w);
    Sound.play(won ? 'victory' : 'defeat');
    updateScore(score);
    $('outcome').textContent = won ? 'Victory' : 'Defeat';
    $('outcome').className = w === (won ? 0 : 1) ? '' : 'b';
    $('rA').textContent = teams[0]; $('rB').textContent = teams[1];
    $('final').textContent = score.join(' - ');
    for (const [t, id] of [[0, 'sideA'], [1, 'sideB']]) {
      $(id).replaceChildren(el('h4', '', `${teams[t]} · ${t === w ? 'Win' : 'Loss'}`),
        ...active.filter(i => Sim.teamOf(i) === t).map(i => card(i, stats, active, best)));
    }
    const s = stats.players[best], star = card(best, stats, [], -1);
    star.append(el('h3', '', 'Match MVP'), el('small', '', `${Sim.mvpScore(s)} MVP points · ${teams[Sim.teamOf(best)]}`));
    $('mvp').className = Sim.teamOf(best) ? 'b' : '';
    $('mvp').innerHTML = CROWN;
    $('mvp').append(star);
    const saves = t => active.filter(i => Sim.teamOf(i) === t).reduce((n, i) => n + stats.players[i].saves, 0);
    $('summary').textContent = `Score ${score.join('-')}  |  Longest rally ${stats.longestRally} shots  |  Smashes landed ${stats.smashesLanded}  |  Saves ${saves(0)}-${saves(1)}`;
    setOverButtons();
    $('over').hidden = false;
    $('over').scrollTop = 0;
  }

  /* ---------- loop ---------- */
  function frame(ms) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (ms - last) / 1000 || 0); last = ms;
    if (!playing) return;
    let view = null;
    if (local) {
      const m = local.match, masks = Input.masks(local.two);
      acc += dt;
      const events = [];
      while (acc >= Sim.TICK) {
        Sim.step(m, [masks[0] | local.latch[0], 0, masks[1] | local.latch[1], 0], Bot.think);
        local.latch = [0, 0]; acc -= Sim.TICK;
        events.push(...m.events.splice(0));
      }
      view = Sim.unpack({ ...Sim.pack(m), e: events });
    } else if (room) {
      if (room.phase === 'match') Net.input(Input.masks(room.you.length > 1));
      view = Net.view();
      $('ping').textContent = Net.ping ? Net.ping + ' ms' : '';
    }
    if (view) {
      for (const e of view.events) {
        Render.event(e);
        if (e[0] !== 'over' && e[0] !== 'land') Sound.play(e[0]);
      }
      updateScore(view.score);
      if (local && view.state === 'over') showOver(view.score, local.match.stats, Sim.mvp(local.match.stats, local.match.mode, view.score));
    }
    $('banner').textContent = overShown ? '' : banner(view);
    Render.draw(view, names, chars, ms / 1000, dt);
  }

  /* ---------- wiring ---------- */
  Input.onChange = () => {
    if (local) { const k = Input.masks(local.two); local.latch[0] |= k[0]; local.latch[1] |= k[1]; }
    else if (room && room.phase === 'match') Net.input(Input.masks(room.you.length > 1));
  };
  for (const b of $('homeMode').children) b.onclick = () => setMode(b.dataset.mode);
  for (const b of $('lobbyMode').children) b.onclick = () => Net.send({ t: 'config', mode: b.dataset.mode });
  $('lLevel').onchange = e => Net.send({ t: 'config', level: +e.target.value });
  $('lGoal').onchange = e => Net.send({ t: 'config', goal: +e.target.value });
  $('lPowerups').onchange = e => Net.send({ t: 'config', powerups: e.target.checked });
  $('create').onclick = () => {
    $('homeNote').textContent = 'Creating room…';
    Net.create(myName());
    // New rooms default to 2v2; apply the home-screen choices once we are in.
    const cfg = { t: 'config', mode, map, level: +$('level').value, goal: +$('goal').value, powerups: $('powerups').checked };
    const onWelcome = setInterval(() => { if (room) { clearInterval(onWelcome); Net.send(cfg); } }, 50);
    setTimeout(() => clearInterval(onWelcome), 5000);
  };
  const join = () => {
    const code = $('code').value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return ($('homeNote').textContent = 'Type the 4-letter room code.');
    $('homeNote').textContent = 'Joining…';
    Net.join(code, myName());
  };
  $('join').onclick = join;
  $('code').onkeydown = e => { if (e.key === 'Enter') join(); };
  $('solo').onclick = () => startLocal(false);
  $('couch').onclick = () => startLocal(true);
  $('leave').onclick = () => goHome();
  $('start').onclick = () => Net.send({ t: 'start' });
  $('local2').onclick = () => Net.send({ t: 'local2' });
  $('copy').onclick = () => {
    const i = $('link'); i.select();
    const done = ok => { $('copy').textContent = ok ? 'Copied' : 'Press Ctrl+C'; setTimeout(() => ($('copy').textContent = 'Copy'), 1500); };
    // navigator.clipboard does not exist on plain http://26.x addresses, so keep the fallback.
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(i.value).then(() => done(true), () => done(false));
    else done(document.execCommand('copy'));
  };
  $('rematch').onclick = () => {
    if (!local) return Net.send({ t: 'rematch' });
    local.match = Sim.createMatch(local.cfg);
    beginMatch('OFFLINE');
  };
  const exit = () => {
    if (local) return goHome();
    if (room && room.host) Net.send({ t: 'lobby' }); else goHome();
  };
  $('toLobby').onclick = exit;
  $('back').onclick = () => {
    $('back').blur();
    const now = performance.now();
    if (now - leaveArmed > 2500 && $('over').hidden) { leaveArmed = now; return flash('Press again to leave this match'); }
    leaveArmed = 0; exit();
  };
  const syncMute = () => { $('mute').textContent = Sound.muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', Sound.muted); };
  $('mute').onclick = () => { Sound.toggle(); syncMute(); $('mute').blur(); };
  addEventListener('pointerdown', () => Sound.unlock(), { once: true });
  addEventListener('keydown', () => Sound.unlock(), { once: true });
  addEventListener('resize', () => { if (playing) fit(); });
  for (const [i, id] of [[0, 'teamNameA'], [1, 'teamNameB']]) {
    let timer = 0;
    const push = () => { clearTimeout(timer); Net.send({ t: 'team', team: i, name: $(id).value }); };
    $(id).oninput = () => { clearTimeout(timer); timer = setTimeout(push, 250); };
    $(id).onchange = push;                                   // also flushes before Start is clicked
  }
  $('char').onclick = () => Net.send({ t: 'char', local: 0 });
  $('char2').onclick = () => Net.send({ t: 'char', local: 1 });
  buildMaps($('homeMaps'), setMap);
  buildMaps($('lobbyMaps'), id => Net.send({ t: 'config', map: id }));
  Render.onArt = () => {
    for (const box of [$('homeMaps'), $('lobbyMaps')]) for (const b of box.children) Render.thumbnail(b.firstChild, b.dataset.map);
  };
  setMap(pref('gcr-map'));
  for (const x of ['A', 'B']) {
    const input = $('oTeam' + x);
    input.value = pref('gcr-team' + x) || '';
    input.onchange = () => pref('gcr-team' + x, input.value);
  }

  syncMute();
  $('name').value = pref('gcr-name') || '';
  setMode(pref('gcr-mode') === '1v1' ? '1v1' : '2v2');
  const invite = new URLSearchParams(location.search).get('room') || (location.pathname.match(/^\/room[=/]([a-z]{4})$/i) || [])[1];
  if (invite) { $('code').value = invite.toUpperCase(); join(); }
  requestAnimationFrame(frame);
})();
