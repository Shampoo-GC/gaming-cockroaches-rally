/* Canvas renderer: five maps, four roach characters, rackets and shuttlecock. */
const Render = (() => {
  const TEAM = ['#4db8ff', '#ff8a3d'];
  const COLORS = [TEAM[0], TEAM[0], TEAM[1], TEAM[1]];       // indexed by slot
  /* Body build and palette per character. Cosmetic only: hitboxes are identical. */
  const LOOKS = [
    { key: 'sparky', size: 1, w: 17, h: 66, body: '#b4532a', dark: '#6e2616', belly: '#d98a4e', head: 17 },
    { key: 'pip', size: 0.98, w: 25, h: 62, body: '#93b84a', dark: '#4f7a2a', belly: '#d7e08e', head: 19 },
    { key: 'cosmo', size: 1.12, w: 29, h: 68, body: '#54284a', dark: '#2c1228', belly: '#72406a', head: 19 },
    { key: 'midge', size: 0.86, w: 18, h: 52, body: '#48a9c6', dark: '#1f5f86', belly: '#9fdbe4', head: 21 }
  ];
  const images = {};
  function image(name) {
    if (!images[name]) { const i = new Image(); i.onload = () => onArt(); i.src = `/img/${name}.jpg`; images[name] = i; }
    return images[name];
  }
  let onArt = () => {}, map = 'classic';
  const THEME = {
    classic: { floor: '#150a18', grid: '#ff3d8b', dim: 0 },
    neon: { floor: '#0d0830', grid: '#b36bff', dim: 0.38 },
    alley: { floor: '#0b1219', grid: '#3d6f8f', dim: 0.3 },
    volcano: { floor: '#1b0d0a', grid: '#ff6a1f', dim: 0.3 },
    glitch: { floor: '#140c24', grid: '#c88bff', dim: 0.55 }
  };
  const POWER = [['#ffe14d', 'BIG'], ['#8dff5a', 'SPD'], ['#b36bff', 'ZAP']];
  const cv = document.getElementById('c'), g = cv.getContext('2d');
  const bg = document.createElement('canvas');
  let court = null, scale = 1, trail = [], sparks = [], fx = [], spin = 0;
  const fresh = () => ({ squash: 0, walk: 0, px: null, py: null, flash: 0 });

  function path(pts, close = true) {
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath();
  }
  function line(pts, color, w) { g.strokeStyle = color; g.lineWidth = w; path(pts, false); g.stroke(); }
  /* Cheap glow: a wide faint stroke under a crisp one (shadowBlur is too slow per frame). */
  function neon(pts, color, w, close = false) {
    g.strokeStyle = color; path(pts, close);
    g.globalAlpha = 0.22; g.lineWidth = w * 3.5; g.stroke();
    g.globalAlpha = 1; g.lineWidth = w; g.stroke();
  }

  function resize(mode, mapId) {
    court = Sim.court(mode); map = THEME[mapId] ? mapId : 'classic';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // Fit the whole court in the window: the camera zooms out as the court gets wider.
    cv.style.width = '100%';
    const w = Math.round(Math.min(cv.parentElement.clientWidth || court.W, Math.max(320, (innerHeight - 170) * court.W / court.H)));
    cv.style.width = w + 'px'; cv.style.margin = '0 auto';
    cv.style.aspectRatio = court.W + '/' + court.H;
    cv.width = Math.round(w * dpr); cv.height = Math.round(w * dpr * court.H / court.W);
    scale = cv.width / court.W;
    drawBackground();
    trail = []; sparks = []; fx = [0, 1, 2, 3].map(fresh);
  }

  /* Static scenery for one map. Also used for the map picker thumbnails. */
  function paint(b, c, id) {
    const th = THEME[id], floorH = c.H - c.FLOOR;
    const sky = b.createLinearGradient(0, 0, 0, c.H);
    sky.addColorStop(0, '#08060c'); sky.addColorStop(1, '#1c0c1d');
    b.fillStyle = sky; b.fillRect(0, 0, c.W, c.H);
    if (id === 'classic') {
      b.lineWidth = 1; b.strokeStyle = '#ff3d8b18';
      for (let x = c.NET % 52; x < c.W; x += 52) { b.beginPath(); b.moveTo(x, 0); b.lineTo(x, c.FLOOR); b.stroke(); }
      for (let y = c.FLOOR; y > 0; y -= 52) { b.beginPath(); b.moveTo(0, y); b.lineTo(c.W, y); b.stroke(); }
    } else {
      const img = image('map-' + id);
      if (img.complete && img.naturalWidth) {                  // cover the sky area, anchored to the floor
        const k = Math.max(c.W / img.naturalWidth, c.FLOOR / img.naturalHeight);
        const w = img.naturalWidth * k, h = img.naturalHeight * k;
        b.drawImage(img, (c.W - w) / 2, c.FLOOR - h, w, h);
      }
      b.fillStyle = `rgba(6,4,12,${th.dim})`; b.fillRect(0, 0, c.W, c.FLOOR);
    }
    b.fillStyle = th.floor; b.fillRect(0, c.FLOOR, c.W, floorH);
    b.lineWidth = 1.5;
    if (id === 'classic' || id === 'neon') {                   // perspective grid
      b.strokeStyle = th.grid + (id === 'neon' ? 'cc' : '55');
      for (let i = -15; i <= 15; i++) { b.beginPath(); b.moveTo(c.NET + i * 46, c.FLOOR); b.lineTo(c.NET + i * 92, c.H); b.stroke(); }
      for (let y = 6, s = 8; y < floorH; y += s, s *= 1.5) { b.beginPath(); b.moveTo(0, c.FLOOR + y); b.lineTo(c.W, c.FLOOR + y); b.stroke(); }
    } else {
      let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < c.W / 9; i++) {
        const x = rnd() * c.W, y = c.FLOOR + 6 + rnd() * (floorH - 10), w = 12 + rnd() * 50;
        if (id === 'alley') { b.fillStyle = ['#ff5a6e33', '#3de8ff30', '#ffb13d28'][i % 3]; b.fillRect(x, y, 3 + rnd() * 4, 8 + rnd() * 30); }
        else if (id === 'glitch') { b.fillStyle = ['#2a1646', '#3d2066', '#c88bff55', '#05030a'][i % 4]; b.fillRect(x, y, w, 4 + rnd() * 14); }
        else {                                                 // lava cracks
          b.strokeStyle = i % 3 ? '#ff5a14' : '#ffb13d'; b.beginPath(); b.moveTo(x, y);
          b.lineTo(x + w * 0.4, y + rnd() * 10 - 5); b.lineTo(x + w * 0.7, y + rnd() * 12 - 6); b.stroke();
        }
      }
    }
    for (const [x0, x1, col] of [[c.LEFT, c.NET, TEAM[0]], [c.NET, c.RIGHT, TEAM[1]]]) {
      for (const [w, a] of [[10, '33'], [3, 'ff']]) { b.strokeStyle = col + a; b.lineWidth = w; b.beginPath(); b.moveTo(x0, c.FLOOR + 2); b.lineTo(x1, c.FLOOR + 2); b.stroke(); }
      b.lineWidth = 3; b.beginPath(); const e = x0 === c.LEFT ? x0 : x1; b.moveTo(e, c.FLOOR - 14); b.lineTo(e, c.FLOOR + 14); b.stroke();
    }
  }
  function drawBackground() {
    bg.width = cv.width; bg.height = cv.height;
    const b = bg.getContext('2d');
    b.scale(scale, scale);
    paint(b, court, map);
  }
  function thumbnail(canvas, id) {
    const c = Sim.court('1v1'), b = canvas.getContext('2d');
    canvas.width = 160; canvas.height = 100;
    b.setTransform(160 / c.W, 0, 0, 100 / c.H, 0, 0);
    paint(b, c, id);
  }

  /* Light moving effects on top of the static scenery. */
  function ambient(t) {
    const c = court, r = (i, k) => (Math.sin(i * k) * 43758.5453) % 1;
    const n = i => Math.abs(r(i + 1, 12.9898)), m = i => Math.abs(r(i + 1, 78.233));
    if (map === 'alley') for (let i = 0; i < 70; i++) {
      const x = n(i) * c.W, y = (m(i) * c.FLOOR + t * 620) % c.FLOOR;
      line([[x, y], [x - 3, y + 14]], '#a9d4ff44', 1);
    } else if (map === 'volcano') for (let i = 0; i < 36; i++) {
      const y = c.FLOOR - ((m(i) * c.FLOOR + t * (20 + n(i) * 40)) % c.FLOOR), x = n(i) * c.W + Math.sin(t + i) * 12;
      g.fillStyle = i % 2 ? '#ff7a2faa' : '#ffd24d88'; g.fillRect(x, y, 2.5, 2.5);
    } else if (map === 'glitch') for (let i = 0; i < 8; i++) {
      const step = Math.floor(t * 3 + i);
      g.fillStyle = i % 2 ? '#c88bff2e' : '#3de8ff24'; g.fillRect(n(i + step) * c.W, m(i * 3 + step) * c.FLOOR, 30 + n(i) * 90, 3);
    } else if (map === 'neon') {
      const x = (t * 180) % (c.W + 200) - 100;
      line([[x, c.FLOOR + 14], [x + 70, c.FLOOR + 14]], '#3de8ffaa', 2);
    }
  }

  function drawNet() {
    const c = court, x = c.NET, t = c.TOP, f = c.FLOOR;
    g.fillStyle = '#ff3d8b14'; path([[x - 12, f], [x - 5, t + 10], [x + 5, t + 10], [x + 12, f]]); g.fill();
    for (let y = t + 12; y < f - 6; y += 16) line([[x - 7, y], [x, y + 8], [x + 7, y]], '#ff3d8b88', 1.5);
    neon([[x, f], [x, t]], '#f7eefa', 3);
    neon([[x - 9, t + 6], [x, t - 6], [x + 9, t + 6], [x, t + 14]], '#ff3d8b', 2.5, true);
    g.fillStyle = '#f7eefa'; path([[x - 16, f + 2], [x, f - 10], [x + 16, f + 2]]); g.fill();
  }

  function oval(x, y, rx, ry, fill, edge, w = 2) {
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 6.2832);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (edge) { g.strokeStyle = edge; g.lineWidth = w; g.stroke(); }
  }
  function leaf(x, y, len, angle) {
    g.save(); g.translate(x, y); g.rotate(angle);
    g.fillStyle = '#5f9a36'; g.strokeStyle = '#2f5a1c'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.5, -len * 0.45, len, 0); g.quadraticCurveTo(len * 0.5, len * 0.45, 0, 0);
    g.fill(); g.stroke(); line([[2, 0], [len * 0.8, 0]], '#a9d46a', 1); g.restore();
  }
  function eye(x, y, r, iris) {
    oval(x, y, r, r * 1.1, '#fff', '#1a0d14', 1.5); oval(x + r * 0.25, y, r * 0.6, r * 0.7, iris);
    oval(x + r * 0.35, y, r * 0.3, r * 0.4, '#120a10'); oval(x + r * 0.5, y - r * 0.3, r * 0.18, r * 0.18, '#fff');
  }

  /* Head drawn around (0,0), facing right. */
  function head(look, t, facing) {
    const r = look.head, k = look.key;
    oval(0, 0, r, r * 0.93, look.body, '#1a0d14', 2.5);
    oval(-r * 0.25, -r * 0.45, r * 0.45, r * 0.25, '#ffffff24');
    if (k === 'sparky') {
      line([[-r, -6], [r - 2, -10]], '#eaf6ff', 6); line([[-r, -6], [r - 2, -10]], '#3d9be9', 2);
      for (const [x, s] of [[0, 7], [12, 6]]) { eye(x, 1, s - 2, '#8a4b1e'); oval(x, 1, s, s, '#bfe8ff33', '#dfe6ee', 2.5); }
      line([[-r, -1], [-7, 1]], '#8f98a3', 2.5);
    } else if (k === 'cosmo') {
      eye(0, -1, 4.5, '#7a2c3c'); eye(11, -1, 4, '#7a2c3c');
      line([[-6, -10], [5, -5]], '#1a0d14', 3.5); line([[8, -5], [16, -9]], '#1a0d14', 3.5);
      g.fillStyle = '#fff'; g.fillRect(1, 8, 12, 4); line([[1, 8], [13, 8], [13, 12], [1, 12], [1, 8]], '#1a0d14', 1.5);
    } else {
      eye(1, -2, r * 0.3, k === 'pip' ? '#8a5a12' : '#2f86c9'); eye(r * 0.68, -2, r * 0.25, k === 'pip' ? '#8a5a12' : '#2f86c9');
      oval(-3, 7, 4, 2.5, '#ff7a9a99'); oval(r * 0.8, 6, 2.5, 2, '#ff7a9a99');
      if (k === 'pip') {
        g.fillStyle = '#e8862a'; path([[-r - 1, -6], [-r + 3, -r + 1], [2, -r - 3], [r - 2, -r * 0.6], [r - 1, -9], [0, -12]]); g.fill();
        path([[-r, -8], [-r - 14, -14 + Math.sin(t * 7) * 2], [-r - 9, -4]]); g.fill();
        path([[-r, -6], [-r - 13, 3 + Math.sin(t * 6) * 2], [-r - 4, 1]]); g.fill();
      } else {
        line([[-r + 1, -8], [0, -r + 5], [r - 3, -r * 0.55]], '#ff7fb0', 7); line([[-r + 2, -9], [0, -r + 4]], '#ffe3ee', 2);
        line([[-r, -8], [-r - 12, -13 + Math.sin(t * 8) * 3]], '#ff7fb0', 4); line([[-r, -7], [-r - 11, Math.sin(t * 7) * 3]], '#ff7fb0', 4);
      }
    }
    if (k !== 'cosmo') { g.fillStyle = '#5a1024'; g.beginPath(); g.arc(6, 7, 5.5, 0, 3.1416); g.fill(); oval(6, 10.5, 3, 1.5, '#ff7a8a'); }
    else if (facing) line([[-r + 3, 4], [-r + 9, 9]], '#1a0d14', 1.5);
  }

  function drawRoach(p, slot, char, label, t, dt, serving) {
    const look = LOOKS[char] || LOOKS[0], team = COLORS[slot], d = slot < 2 ? 1 : -1, v = fx[slot], floor = court.FLOOR;
    const vx = v.px === null ? 0 : (p.x - v.px) / Math.max(dt, 0.001);
    const vy = v.py === null ? 0 : (p.y - v.py) / Math.max(dt, 0.001);
    if (v.py !== null && v.py < floor - 3 && p.y >= floor - 0.5) v.squash = -0.28;      // landing squash
    if (v.py !== null && v.py >= floor - 0.5 && p.y < floor - 1) v.squash = 0.22;       // take-off stretch
    v.px = p.x; v.py = p.y; v.squash *= Math.pow(0.002, dt); v.flash = Math.max(0, v.flash - dt * 4);
    const moving = Math.abs(vx) > 20 && p.y >= floor - 1;
    v.walk += moving ? dt * 18 : 0;
    const air = p.y < floor - 1, stretch = 1 + v.squash + (air ? Math.min(0.08, Math.abs(vy) / 4000) : 0);
    const { w, h } = look, size = look.size * (court.half > 375 ? 1.2 : 1), cy = -18 - h / 2, headY = -16 - h - look.head * 0.35;

    // team ring under the feet
    oval(p.x, floor + 3, 30 - (floor - p.y) * 0.08, 6, team + '40', team, 2);

    g.save(); g.translate(p.x, p.y); g.scale(d * size / Math.sqrt(stretch), size * stretch);   // drawn facing right
    g.lineJoin = 'round'; g.lineCap = 'round';
    // six jointed legs
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1, n = i % 3, step = moving ? Math.sin(v.walk + n * 2.1 + (side > 0 ? 3.14 : 0)) * 6 : 0;
      const hip = [side * w * 0.6, cy - 6 + n * 14], knee = [side * (w + 9 + n * 2), cy + 1 + n * 14 - (air ? 7 : 0)];
      const foot = [side * (w * 0.8 + 3 + n * 7) + step, air ? -12 + n * 3 : -Math.max(0, step) * 0.5];
      const thick = look.key === 'cosmo' ? 6.5 : 4.5;
      line([hip, knee, foot], '#f7eefa66', thick + 2.5); line([hip, knee, foot], look.dark, thick);
      if (look.key === 'sparky' && n === 0) line([[knee[0] - 3, knee[1] - 2], [knee[0] + 3, knee[1] + 2]], '#4db8ff', 6);
    }
    // wings behind the body
    g.fillStyle = look.dark; g.strokeStyle = '#1a0d14'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-w * 0.2, cy - h * 0.42);
    g.quadraticCurveTo(-w - 22, cy - 6, -w - 10 - (air ? 8 : 0), cy + h * 0.55); g.quadraticCurveTo(-w * 0.4, cy + h * 0.3, 0, cy); g.fill(); g.stroke();
    // antennae bob
    for (const [n, ph] of [[0, 0], [1, 1.7]]) {
      const bob = Math.sin(t * 4 + ph + slot) * 4 - Math.min(6, Math.abs(vx) / 60);
      for (const [col, lw] of [['#f7eefa66', 4.5], [look.dark, 2.5]]) {
        g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(n * 8, headY - look.head + 4);
        g.quadraticCurveTo(-4 + n * 22, headY - 44 + bob, -34 + n * 46, headY - 36 + bob * 1.8); g.stroke();
      }
    }
    // body with segmented belly; the light rim keeps it readable on dark maps
    oval(0, cy, w + 2, h / 2 + 2, null, '#f7eefa88', 1.5);
    oval(0, cy, w, h / 2, look.body, '#1a0d14', 2.5);
    oval(w * 0.18, cy + 3, w * 0.66, h * 0.4, look.belly);
    for (let i = -1; i <= 2; i++) line([[w * 0.18 - w * 0.55, cy + i * h * 0.13], [w * 0.18, cy + i * h * 0.13 + 4], [w * 0.18 + w * 0.55, cy + i * h * 0.13]], look.dark + 'aa', 1.5);
    if (look.key === 'cosmo') {
      g.fillStyle = '#f2c230'; path([[-w + 2, cy - 17], [w - 2, cy - 17], [w + 1, cy + 8], [-w - 1, cy + 8]]); g.fill();
      line([[-w, cy + 8], [w, cy + 8]], '#fff3c4', 3);
      g.save(); g.translate(4, cy + 2); g.scale(d, 1); g.fillStyle = '#3a1d0a'; g.textAlign = 'center';
      g.font = '900 17px "Segoe UI",system-ui,sans-serif'; g.fillText('#9', 0, 0); g.restore();
    } else if (look.key === 'pip') {
      for (const [x, a] of [[-12, 2.3], [-3, 1.85], [7, 1.3], [14, 0.8]]) leaf(x, cy - h * 0.3, 21, a);
      g.fillStyle = '#e8862a'; path([[-8, cy - h * 0.34], [13, cy - h * 0.34], [4, cy - h * 0.12]]); g.fill();
    } else if (look.key === 'sparky') {
      line([[-w + 3, cy - 14], [-2, cy - 6]], '#f0b27a', 2);
    }
    g.translate(4, headY); head(look, t, d > 0);
    g.restore();

    drawPaddle(p, slot, t, d, size);
    g.textAlign = 'center'; g.font = '800 14px "Segoe UI",system-ui,sans-serif';
    const ly = p.y - 162, lw = g.measureText(label).width + 14;
    g.fillStyle = '#08060cdd'; g.fillRect(p.x - lw / 2, ly - 13, lw, 18);
    g.fillStyle = '#fff'; g.fillText(label, p.x, ly + 1);
    g.fillStyle = team; g.fillRect(p.x - lw / 2, ly + 5, lw, 3);
    if (p.held) { g.fillStyle = '#ffffff40'; g.fillRect(p.x - 22, ly - 22, 44, 5); g.fillStyle = team; g.fillRect(p.x - 22, ly - 22, 44 * p.charge, 5); }
    if (serving) { g.fillStyle = '#fff'; path([[p.x - 7, ly - 34], [p.x + 7, ly - 34], [p.x, ly - 25]]); g.fill(); }
  }

  function drawPaddle(p, slot, t, d, size) {
    const team = COLORS[slot], v = fx[slot], smash = p.type === 'smash';
    const a = p.swing ? (smash ? 0.75 : 0.25) : p.held ? -2.3 : -0.9 + Math.sin(t * 3 + slot) * 0.06;
    const sx = p.x + d * 10 * size, sy = p.y - 58 * size, hx = sx + d * Math.cos(a) * 22, hy = sy + Math.sin(a) * 22;
    const big = (p.big ? 1.45 : 1) * (1 + v.flash * 0.25);
    const glow = p.zap ? '#b36bff' : p.big ? '#ffe14d' : p.fast ? '#8dff5a' : team;
    line([[sx, sy], [hx, hy]], '#1a0d14', 6); line([[sx, sy], [hx, hy]], '#f7eefa', 2);
    g.save(); g.translate(hx, hy); g.scale(d, 1); g.rotate(a);
    line([[-4, 0], [8, 0]], '#2a1a24', 6); line([[8, 0], [20, 0]], '#cfd6e0', 2.5);
    const rx = 15 * big, ry = 12 * big, x = 20 + rx;
    if (p.swing || v.flash > 0 || p.big || p.zap || p.fast) oval(x, 0, rx + 5, ry + 5, glow + '55');
    g.save(); g.beginPath(); g.ellipse(x, 0, rx, ry, 0, 0, 6.2832); g.clip();
    for (let i = -18; i <= 18; i += 5) { line([[x + i, -ry], [x + i, ry]], '#ffffff88', 0.8); line([[x - rx, i], [x + rx, i]], '#ffffff88', 0.8); }
    g.restore();
    oval(x, 0, rx, ry, null, glow, 3);
    if (p.swing && smash) neon([[x + 4, -ry - 6], [x + rx + 8, -5], [x + rx + 8, 8]], '#fff', 2);
    g.restore();
  }

  /* Shuttlecock: cork leads, feathers trail behind. Flight physics are unchanged. */
  function drawBall(B, t, dt) {
    const speed = Math.hypot(B.vx, B.vy), heat = B.live ? Math.min(1, speed / 900) : 0;
    spin += dt * (2 + heat * 14);
    if (B.live) trail.push([B.x, B.y]); else trail.shift();
    while (trail.length > 4 + heat * 14) trail.shift();
    const hot = B.set ? '#ffe14d' : heat > 0.72 ? '#ffffff' : '#cfe6ff';
    for (let i = 1; i < trail.length; i++) {
      g.globalAlpha = (i / trail.length) * (0.2 + heat * 0.45);
      line([trail[i - 1], trail[i]], hot, 1 + (i / trail.length) * 9);
    }
    g.globalAlpha = 1;
    const y = Math.max(14, B.y);                         // pinned marker when above the view
    const angle = B.live ? Math.atan2(B.vy, B.vx) : Math.PI / 2;
    g.save(); g.translate(B.x, y); g.rotate(angle);
    for (let i = 0; i < 7; i++) {
      const s = (i - 3) / 3, wob = Math.sin(spin + i) * 0.8;
      g.fillStyle = i % 2 ? '#f4ecd8' : '#ffffff'; g.strokeStyle = '#8b8170'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(1, s * 4);
      g.quadraticCurveTo(-13, s * 13 - 4, -25, s * 13 + wob); g.quadraticCurveTo(-13, s * 13 + 4, 1, s * 4 + 1.5);
      g.fill(); g.stroke();
    }
    line([[-11, -8], [-11, 8]], '#d9cfb8', 1.5);
    g.fillStyle = '#efe6d0'; g.strokeStyle = '#1a0d14'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(3, 0, 7, -Math.PI / 2, Math.PI / 2); g.lineTo(0, 7); g.lineTo(0, -7); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#2f8a57'; g.fillRect(-1, -7, 4, 14);
    g.restore();
  }

  function drawPowerup(o, t) {
    const [col, label] = POWER[o.type], r = 15 + Math.sin(t * 6) * 2;
    const pts = Array.from({ length: 6 }, (_, i) => [o.x + Math.cos(i * 1.047 + t) * r, o.y + Math.sin(i * 1.047 + t) * r]);
    g.fillStyle = col + '33'; path(pts); g.fill(); neon(pts, col, 2, true);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 10px system-ui'; g.fillText(label, o.x, o.y + 4);
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, s = 60 + Math.random() * 260;
      sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.4, color });
    }
  }

  function drawBackgroundIfReady() { if (court) drawBackground(); }

  return {
    COLORS, TEAM, resize, thumbnail,
    set onArt(f) { onArt = () => { drawBackgroundIfReady(); f(); }; },
    event([type, who, x, y]) {
      if (type === 'smash') { burst(x, y, '#fff', 22); fx[who].flash = 1; }
      else if (type === 'hit' || type === 'drop' || type === 'set') { burst(x, y, COLORS[who], 8); fx[who].flash = 0.7; }
      else if (type === 'power') burst(x, y, '#ffe14d', 24);
      else if (type === 'point') burst(x, y, TEAM[who], 36);
      else if (type === 'net') burst(x, y, '#fff', 6);
    },
    draw(view, names, chars, t, dt) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(bg, 0, 0);
      g.setTransform(scale, 0, 0, scale, 0, 0);
      g.lineJoin = 'round'; g.lineCap = 'round';
      ambient(t);
      drawNet();
      if (!view) return;
      for (const o of view.powerups) drawPowerup(o, t);
      view.players.forEach((p, i) => p && drawRoach(p, i, chars[i], names[i], t, dt, view.state === 'serve' && view.server === i));
      const B = view.ball;
      if (B.live && view.state === 'rally') {
        const x = Bot.landing({ ball: B, c: court });
        neon([[x - 10, court.FLOOR + 18], [x, court.FLOOR + 9], [x + 10, court.FLOOR + 18]], '#f7eefa', 2);
      }
      drawBall(B, t, dt);
      sparks = sparks.filter(s => (s.life -= dt) > 0);
      for (const s of sparks) {
        s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 500 * dt;
        g.globalAlpha = Math.min(1, s.life * 3); line([[s.x, s.y], [s.x - s.vx * 0.025, s.y - s.vy * 0.025]], s.color, 2.5);
      }
      g.globalAlpha = 1;
    }
  };
})();
