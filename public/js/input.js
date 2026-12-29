/* Keyboard and touch -> key bitmasks. */
const Input = (() => {
  const { K } = Sim;
  const P1 = { KeyA: K.L, KeyD: K.R, KeyW: K.JUMP, Space: K.HIT, KeyE: K.SMASH, KeyK: K.SMASH, KeyI: K.DROP, KeyL: K.DROP };
  const P2 = { ArrowLeft: K.L, ArrowRight: K.R, ArrowUp: K.JUMP, Enter: K.HIT, NumpadEnter: K.HIT, Comma: K.SMASH, Period: K.DROP };
  const down = new Set();
  let touch = 0, active = false, onChange = () => {};
  const typing = e => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  const maskFor = map => { let m = 0; for (const c of down) m |= map[c] || 0; return m; };

  addEventListener('keydown', e => {
    if (!active || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(e.code in P1) && !(e.code in P2) && e.code !== 'ArrowDown') return;
    e.preventDefault();
    if (!down.has(e.code)) { down.add(e.code); onChange(); }
  });
  addEventListener('keyup', e => { if (down.delete(e.code)) onChange(); });
  addEventListener('blur', () => { down.clear(); touch = 0; onChange(); });

  for (const b of document.querySelectorAll('#pad button')) {
    const bit = +b.dataset.k;
    const set = on => { touch = on ? touch | bit : touch & ~bit; b.classList.toggle('down', on); onChange(); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); set(true); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => set(false));
    b.addEventListener('contextmenu', e => e.preventDefault());
  }
  return {
    /* two=false: arrows also drive player 1 */
    masks(two) { return two ? [maskFor(P1) | touch, maskFor(P2)] : [maskFor(P1) | maskFor(P2) | touch, 0]; },
    set active(v) { active = v; if (!v) { down.clear(); touch = 0; } },
    set onChange(f) { onChange = f; }
  };
})();
