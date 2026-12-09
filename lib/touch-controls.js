// Fighting-game multi-touch controls for phones and touch devices.
//
// Input path (zero WASM rebuild): each Player 1 / Pause action has a key of its own (touchKeys),
// one that neither the game nor the player's keyboard bindings use, and a touch dispatches
// KeyboardEvents for it on window, which runtime/host_web.c writes straight into WASM linear
// memory (HEAPU8[keys + k]). The game page binds those keys to the actions in the controls text
// it hands the runtime (touchRuntimeText, lib/controls-host.js). So the touch buttons do not
// depend on the keyboard bindings: they used to press each action's first keyboard key, and an
// action whose key had been cleared in Controls left its touch button dead.
//
// Ergonomics:
//   - Left thumb: single PointerEvent capture surface supporting continuous sliding across
//     all 8 directions (quarter-circles, half-circles, back-to-block) in either Fixed
//     Arcade D-Pad mode or Floating Virtual Stick mode.
//   - Right thumb: multi-touch hit-tested arcade cluster using Melty Blood's color-coded
//     .mb-btn jewel palette (A/B/C/D) plus optional macro strip (A+B Dash, A+D, A+B+C),
//     allowing both thumb slides (A -> B -> C) and multi-finger chords.
//   - Physical Bluetooth controllers (Gamepad API) automatically hide the touch overlay
//     in 'auto' visibility mode while remaining manually toggleable from the Menu drawer.

import { current as currentControls, DIK, RESERVED, GAME_KEYS, PAGE_DEFAULT_KEYS, GAME_OTHER_KEYS, PAGE_PAUSE, browserStorage } from './controls-model.js';

// ---- The touch buttons' own keys
export const TOUCH_ACTIONS = Object.freeze(['P1.UP', 'P1.DOWN', 'P1.LEFT', 'P1.RIGHT', 'P1.A', 'P1.B', 'P1.C', 'P1.D', 'P1.AD', 'P1.AB', 'P1.ABC', 'PAUSE']);
// keys a phone has no use for come first; any other key of the runtime's table follows
const TOUCH_KEY_ORDER = ['PageUp', 'PageDown', 'Home', 'End', 'Insert', 'Delete',
  'Numpad7', 'Numpad8', 'Numpad9', 'Numpad4', 'Numpad5', 'Numpad6', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad0',
  'F6', 'F7', 'F8', 'F9', 'F10', 'F1', 'F2', 'F3', 'F4'];
// never a touch key: the game's own keys or port defaults for either player, what the game or the
// page reads for itself (Enter and Backspace: play.js attachExtraKeys), and what the browser keeps
const TOUCH_KEY_NEVER = new Set([...RESERVED, ...Object.keys(GAME_OTHER_KEYS), PAGE_PAUSE, GAME_KEYS.PAUSE,
  ...Object.values(GAME_KEYS[1]), ...Object.values(GAME_KEYS[2]), ...Object.values(PAGE_DEFAULT_KEYS),
  'Enter', 'NumpadEnter', 'Backspace', 'Space', 'Tab', 'AltLeft', 'AltRight']);

/**
 * The key of each touch action, { 'P1.A': 'Home', ... }: the first keys of TOUCH_KEY_ORDER that
 * no keyboard binding in the configuration `c` uses. The same configuration gives the same keys,
 * which is how the touch buttons (here) and the runtime's bindings (touchRuntimeText) agree.
 */
export function touchKeys(c) {
  const taken = new Set(TOUCH_KEY_NEVER);
  for (const ks of Object.values((c && c.keys) || {})) if (Array.isArray(ks)) for (const k of ks) taken.add(k);
  const free = [...new Set([...TOUCH_KEY_ORDER, ...Object.keys(DIK)])].filter((k) => DIK[k] !== undefined && !taken.has(k));
  const out = {};
  TOUCH_ACTIONS.forEach((action, i) => { if (free[i]) out[action] = free[i]; });
  return out;
}

/**
 * Lines for the runtime's controls text (hle_input.c config_parse; added to pageRuntimeText by
 * lib/controls-host.js) that bind the touch keys to their actions. An action's first binding
 * takes the game's own key away from it, so an action the player never changed gets that key
 * back in a line of its own, unless the player gave that key to another action.
 */
export function touchRuntimeText(c) {
  const hex = (code) => `0x${DIK[code].toString(16).padStart(2, '0')}`;
  const userKeys = new Set(Object.values(c.keys).flatMap((ks) => (Array.isArray(ks) ? ks : [])));
  const lines = ['# touch buttons: keys of their own (web-bundle/lib/touch-controls.js)'];
  for (const [action, code] of Object.entries(touchKeys(c))) {
    if (action !== 'PAUSE' && !Object.prototype.hasOwnProperty.call(c.keys, action)
      && !Object.prototype.hasOwnProperty.call(PAGE_DEFAULT_KEYS, action)) {
      const [p, a] = action.split('.');
      const own = GAME_KEYS[p.slice(1)][a];
      if (!userKeys.has(own)) lines.push(`key ${action} ${hex(own)}   # ${own}: the game's key, kept`);
    }
    lines.push(`key ${action} ${hex(code)}   # ${code}: touch`);
  }
  return lines.join('\n') + '\n';
}

export const TOUCH_STORAGE_KEY = 'mbr.touch.v1';

export const TOUCH_DEFAULTS = Object.freeze({
  mode: 'dpad',       // 'dpad' (fixed sliding 8-way pad) | 'stick' (floating stick)
  macros: 'all',      // 'all' (A+B, A+D, A+B+C) | 'dash' (A+B only) | 'none'
  scale: 1,           // 0.85 .. 1.25
  opacity: 0.9,       // 0.45 .. 1.0
  haptics: true,      // light vibration pulse where supported (Android)
  visibility: 'auto', // 'auto' | 'on' | 'off'
});

const clamp = (v, lo, hi, def) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);

export function loadTouchPrefs(storage = browserStorage()) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(TOUCH_STORAGE_KEY) || 'null'); } catch { raw = null; }
  const d = TOUCH_DEFAULTS;
  if (!raw || typeof raw !== 'object') return { ...d };
  return {
    mode: raw.mode === 'stick' ? 'stick' : 'dpad',
    macros: ['all', 'dash', 'none'].includes(raw.macros) ? raw.macros : d.macros,
    scale: clamp(Number(raw.scale), 0.85, 1.25, d.scale),
    opacity: clamp(Number(raw.opacity), 0.45, 1, d.opacity),
    haptics: typeof raw.haptics === 'boolean' ? raw.haptics : d.haptics,
    visibility: ['auto', 'on', 'off'].includes(raw.visibility) ? raw.visibility : d.visibility,
  };
}

export function saveTouchPrefs(p, storage = browserStorage()) {
  try { storage.setItem(TOUCH_STORAGE_KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

/**
 * Cross-browser touch-device layout detection (phones and tablets, any size; does NOT use
 * Chrome-only navigator.deviceMemory). Unattended runs (?run=) always stay on desktop layout.
 */
export function isPhoneLike(vw = window.innerWidth, vh = window.innerHeight, params = new URLSearchParams(location.search)) {
  if (params.get('run')) return false;
  if (params.get('touch') === '1') return true;
  if (params.get('touch') === '0') return false;
  const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const coarse = mm('(pointer: coarse)');
  const noHover = mm('(hover: none)');
  const hasTouch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
  return coarse || (noHover && hasTouch);
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function makeArrow(deg) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('class', 'mb-arr');
  s.setAttribute('aria-hidden', 'true');
  if (deg) s.style.setProperty('--r', `${deg}deg`);
  const u = document.createElementNS(SVG_NS, 'use');
  u.setAttribute('href', '#mb-arr');
  s.append(u);
  return s;
}

// 8 sectors from Math.round(atan2(dy, dx) / (PI/4)), normalized to 0..7
// 0=E, 1=SE, 2=S, 3=SW, 4=W, 5=NW, 6=N, 7=NE
const SECTOR_DIRS = [
  ['RIGHT'],
  ['DOWN', 'RIGHT'],
  ['DOWN'],
  ['DOWN', 'LEFT'],
  ['LEFT'],
  ['UP', 'LEFT'],
  ['UP'],
  ['UP', 'RIGHT'],
];

const DIR_ACTIONS = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

/**
 * Mount the multi-touch fighting-game controller into `#touch-layer` (created if absent)
 * and wire it to the game's key bridge and Menu drawer preferences.
 */
export function attachTouchControls({ onPress = null } = {}) {
  let prefs = loadTouchPrefs();
  const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  const pulse = (ms = 8) => {
    if (prefs.haptics && canVibrate) {
      try { navigator.vibrate(ms); } catch { /* ignore */ }
    }
  };

  // ---- Key dispatch bridge (reference-counted per KeyboardEvent.code)
  const codeRefs = new Map();       // code -> ref count
  const sourceCodes = new Map();    // sourceId (e.g. 'dir:UP', 'ptr:3') -> code
  // the action's touch key; worked out again only when the stored controls change (the model
  // keeps them parsed and hands out a new object when they do: no localStorage read per touch)
  let keysFor = null, keysOf = null;
  const resolveCode = (action) => {
    try {
      const c = currentControls();
      if (!keysFor || c !== keysOf) { keysFor = touchKeys(c); keysOf = c; }
    } catch { if (!keysFor) keysFor = touchKeys(null); }
    return keysFor[action] || null;
  };
  const sendKey = (code, down) => {
    if (!code) return;
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
  };
  const setSource = (sourceId, action, timeStamp) => {
    const prevCode = sourceCodes.get(sourceId) || null;
    const nextCode = action ? resolveCode(action) : null;
    if (prevCode === nextCode) return false;
    if (prevCode) {
      sourceCodes.delete(sourceId);
      const n = (codeRefs.get(prevCode) || 1) - 1;
      if (n <= 0) { codeRefs.delete(prevCode); sendKey(prevCode, false); }
      else codeRefs.set(prevCode, n);
    }
    if (nextCode) {
      sourceCodes.set(sourceId, nextCode);
      const prev = codeRefs.get(nextCode) || 0;
      codeRefs.set(nextCode, prev + 1);
      if (prev === 0) {
        sendKey(nextCode, true);
        if (onPress && Number.isFinite(timeStamp)) onPress(timeStamp);
      }
    }
    return true;
  };

  // ---- DOM structure inside #touch-layer
  let root = document.getElementById('touch-layer');
  if (!root) {
    root = document.createElement('div');
    root.id = 'touch-layer';
    root.setAttribute('aria-label', 'Touch controls');
    document.body.append(root);
  }
  root.replaceChildren();

  // Left thumb zone: fixed 8-way sliding D-pad + floating stick visuals
  const leftZone = document.createElement('div');
  leftZone.className = 'tc-zone tc-left';

  const dpad = document.createElement('div');
  dpad.className = 'tc-dpad';
  dpad.setAttribute('role', 'group');
  dpad.setAttribute('aria-label', 'Directional pad');
  const dpadRing = document.createElement('div');
  dpadRing.className = 'tc-dpad-ring';
  const dirEls = {};
  for (const [id, deg] of [['UP', -90], ['DOWN', 90], ['LEFT', 180], ['RIGHT', 0]]) {
    const arm = document.createElement('span');
    arm.className = `tc-dir tc-dir-${id.toLowerCase()}`;
    const lit = makeArrow(deg); // the pressed look: a glowing copy that only fades in and out (play.html)
    lit.classList.add('tc-dir-lit');
    arm.append(makeArrow(deg), lit);
    dirEls[id] = arm;
    dpadRing.append(arm);
  }
  const diagEls = {};
  for (const cls of ['nw', 'ne', 'sw', 'se']) {
    const pip = document.createElement('span');
    pip.className = `tc-diag tc-diag-${cls}`;
    diagEls[cls] = pip;
    dpadRing.append(pip);
  }
  const dpadNub = document.createElement('span');
  dpadNub.className = 'tc-dpad-nub';
  dpadRing.append(dpadNub);
  dpad.append(dpadRing);

  const stickBase = document.createElement('div');
  stickBase.className = 'tc-stick-base';
  const stickKnob = document.createElement('div');
  stickKnob.className = 'tc-stick-knob';
  stickBase.append(stickKnob);

  leftZone.append(dpad, stickBase);

  // Right thumb zone: macro strip + staggered 2x2 Melty Blood jewel arc
  const rightZone = document.createElement('div');
  rightZone.className = 'tc-zone tc-right';

  const cluster = document.createElement('div');
  cluster.className = 'tc-cluster';

  const macroRow = document.createElement('div');
  macroRow.className = 'tc-macros';
  const macroDefs = [
    { action: 'P1.AB', cls: 'ab', letters: ['A', 'B'], sub: 'Dash', group: 'dash' },
    { action: 'P1.AD', cls: 'ad', letters: ['A', 'D'], sub: '', group: 'extra' },
    { action: 'P1.ABC', cls: 'abc', letters: ['A', 'B', 'C'], sub: '', group: 'extra' },
  ];
  const padButtons = []; // { el, action, kind }
  for (const m of macroDefs) {
    const btn = document.createElement('div');
    btn.className = `tc-macro tc-macro-${m.cls}`;
    btn.dataset.action = m.action;
    btn.dataset.group = m.group;
    btn.setAttribute('role', 'button');
    const textLabel = m.letters.join('+');
    btn.setAttribute('aria-label', m.sub ? `${textLabel} ${m.sub}` : textLabel);
    const combo = document.createElement('span');
    combo.className = 'mb-combo';
    combo.setAttribute('aria-hidden', 'true');
    m.letters.forEach((ch, idx) => {
      if (idx) {
        const plus = document.createElement('span');
        plus.className = 'mb-plus';
        plus.textContent = '+';
        combo.append(plus);
      }
      const b = document.createElement('span');
      b.className = `mb-btn ${ch.toLowerCase()}`;
      b.textContent = ch;
      combo.append(b);
    });
    btn.append(combo);
    if (m.sub) {
      const sub = document.createElement('span');
      sub.className = 'tc-macro-sub';
      sub.textContent = m.sub;
      btn.append(sub);
    }
    macroRow.append(btn);
    padButtons.push({ el: btn, action: m.action, kind: 'macro' });
  }

  const face = document.createElement('div');
  face.className = 'tc-face';
  const faceDefs = [
    { action: 'P1.B', key: 'b', letter: 'B', role: 'mid' },
    { action: 'P1.C', key: 'c', letter: 'C', role: 'strong' },
    { action: 'P1.A', key: 'a', letter: 'A', role: 'weak' },
    { action: 'P1.D', key: 'd', letter: 'D', role: 'shield' },
  ];
  for (const f of faceDefs) {
    const btn = document.createElement('div');
    btn.className = `tc-btn tc-btn-${f.key} mb-btn ${f.key}`;
    btn.dataset.action = f.action;
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-label', `${f.letter} (${f.role})`);
    const span = document.createElement('span');
    span.className = 'tc-btn-letter';
    span.textContent = f.letter;
    btn.append(span);
    face.append(btn);
    padButtons.push({ el: btn, action: f.action, kind: 'face' });
  }

  cluster.append(face, macroRow);
  rightZone.append(cluster);
  root.append(leftZone, rightZone);

  // ---- Where the pad and the buttons are on the screen
  // Measured once and kept: a touch used to measure them again at every move (the pad's ring
  // for each move of the left thumb, all seven buttons twice for each event of the right), and
  // each of those came right after the previous event's own style change (the nub moved, a
  // button lit), so the browser had to lay the page out again in the middle of every touch
  // event. They are measured again when the layout may have changed (the window, the phone
  // turned, full screen, the size and macros chosen in the Menu, the picture's layout: `geo`
  // is dropped) and, so that nothing missed here can last, a moment after a thumb is lifted
  // when the last measure is half a second old (measureSoon).
  // A press itself never measures: it uses what was measured last. It used to measure when it
  // began with nothing held and the last measure was half a second old, which is every press
  // after a rest: a layout read in the one event that has to reach the game first. Measuring
  // is now off the press path, a quarter second after the layout changed or a thumb was
  // lifted, and only while nothing is held: a pressed button is drawn smaller and takes 50 ms
  // to grow back, and what counts as the button is its size at rest (it used to shrink under
  // the finger that pressed it). Only a press that arrives before that has happened measures.
  let geo = null, geoAt = 0;
  const measure = () => {
    const r = dpadRing.getBoundingClientRect();
    const z = leftZone.getBoundingClientRect(); // where a floating stick may be put down
    const g = { ring: { cx: r.left + r.width / 2, cy: r.top + r.height / 2, radius: Math.max(40, Math.min(r.width, r.height) / 2) },
      zone: { left: z.left, top: z.top, right: z.right, bottom: z.bottom, width: z.width, height: z.height }, buttons: [] };
    for (const b of padButtons) {
      if (b.el.offsetParent === null) continue; // hidden macro
      const q = b.el.getBoundingClientRect();
      if (!q.width || !q.height) continue;
      g.buttons.push({ b, left: q.left, right: q.right, top: q.top, bottom: q.bottom,
        cx: q.left + q.width / 2, cy: q.top + q.height / 2, rad: Math.max(q.width, q.height) / 2 + 8 });
    }
    return g;
  };
  let measureTimer = 0;
  const measureSoon = () => {
    clearTimeout(measureTimer);
    measureTimer = setTimeout(() => {
      if (rightPtrs.size || leftPtr !== null) { measureSoon(); return; } // held: again later
      if (geo && performance.now() - geoAt < 500) return;
      geo = measure(); geoAt = performance.now();
    }, 250);
  };
  const geometry = () => {
    if (!geo) { geo = measure(); geoAt = performance.now(); }
    return geo;
  };
  const layoutChanged = () => { geo = null; measureSoon(); };
  window.addEventListener('resize', layoutChanged);
  window.addEventListener('orientationchange', layoutChanged);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', layoutChanged);
  document.addEventListener('fullscreenchange', layoutChanged);
  document.addEventListener('webkitfullscreenchange', layoutChanged);
  document.addEventListener('visibilitychange', layoutChanged);
  // The pad and the buttons follow the picture's layout (play.js layoutCanvas): it sizes the
  // zones, and scales what is in them through variables on the document's own style, and the
  // phone layout is a set of classes on the body.
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(layoutChanged);
    for (const el of [root, leftZone, rightZone, dpad, cluster]) ro.observe(el);
  }
  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(layoutChanged);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    mo.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
  }

  // ---- Left thumb continuous 8-way tracking
  const ptrKinds = new Map(); // pointerId -> pointerType, for each pointer the pad or a button holds
  let leftPtr = null;
  let stickOrigin = null; // { x, y, radius }
  let activeSector = -1;

  const setDirs = (dirs, timeStamp) => {
    for (const d of DIR_ACTIONS) {
      const on = dirs.includes(d);
      setSource(`dir:${d}`, on ? `P1.${d}` : null, timeStamp);
      dirEls[d].classList.toggle('active', on);
    }
    const diag = dirs.length === 2 ? (
      (dirs.includes('UP') ? 'n' : 's') + (dirs.includes('LEFT') ? 'w' : 'e')
    ) : '';
    for (const cls in diagEls) diagEls[cls].classList.toggle('active', cls === diag);
  };

  const resetLeftVisuals = () => {
    dpadNub.style.transform = '';
    dpadRing.classList.remove('held');
    stickBase.classList.remove('active');
    stickKnob.style.transform = '';
  };

  const updateLeftPointer = (e) => {
    let cx, cy, radius;
    if (prefs.mode === 'stick' && stickOrigin) {
      ({ x: cx, y: cy, radius } = stickOrigin);
    } else {
      ({ cx, cy, radius } = geometry().ring);
    }
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    const dead = radius * (prefs.mode === 'stick' ? 0.2 : 0.22);
    const maxTravel = radius * (prefs.mode === 'stick' ? 0.62 : 0.66);
    const clamped = dist > 0 ? Math.min(dist, maxTravel) / dist : 0;
    const vx = dx * clamped;
    const vy = dy * clamped;

    if (prefs.mode === 'stick') {
      stickKnob.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
    } else {
      dpadNub.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
    }

    if (dist < dead) {
      if (activeSector !== -1) { activeSector = -1; setDirs([], e.timeStamp); }
      return;
    }
    const sector = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
    if (sector !== activeSector) {
      activeSector = sector;
      setDirs(SECTOR_DIRS[sector], e.timeStamp);
      pulse(6);
    }
  };

  const clearLeft = () => {
    if (leftPtr !== null) ptrKinds.delete(leftPtr);
    leftPtr = null;
    stickOrigin = null;
    activeSector = -1;
    setDirs([], NaN);
    resetLeftVisuals();
    measureSoon();
  };

  leftZone.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (leftPtr !== null) {
      // One thumb holds the pad. A new touch while it is held means the touch held so far ended
      // without its pointerup reaching the page (see dropTouch below), so the new touch takes the
      // pad over. Before, the pad ignored it, and stayed held until something released everything.
      if (e.pointerType !== 'touch' || ptrKinds.get(leftPtr) !== 'touch') return;
      clearLeft();
    }
    e.preventDefault();
    leftPtr = e.pointerId;
    ptrKinds.set(e.pointerId, e.pointerType);
    try { leftZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (prefs.mode === 'stick') {
      const zr = geometry().zone;
      const radius = Math.max(46, Math.min(68, Math.min(zr.width, zr.height) * 0.36));
      const pad = radius + 6;
      const x = Math.min(zr.right - pad, Math.max(zr.left + pad, e.clientX));
      const y = Math.min(zr.bottom - pad, Math.max(zr.top + pad, e.clientY));
      stickOrigin = { x, y, radius };
      stickBase.style.left = `${x - zr.left}px`;
      stickBase.style.top = `${y - zr.top}px`;
      stickBase.classList.add('active');
    }
    updateLeftPointer(e);
    // lit after geometry() above, which measures when nothing is measured yet: a class changed
    // first would make that measure work the page's styles out again there and then. The class also turns off the nub's
    // glide (play.html), so that it is under the thumb at once: that still holds, the nub's
    // move just above and this class reach the page's next style pass together (nothing
    // between the two reads the layout).
    if (prefs.mode !== 'stick') dpadRing.classList.add('held');
  });
  leftZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== leftPtr) return;
    e.preventDefault();
    updateLeftPointer(e);
  });
  const endLeft = (e) => {
    if (e.pointerId !== leftPtr) return;
    e.preventDefault();
    clearLeft();
  };
  leftZone.addEventListener('pointerup', endLeft);
  leftZone.addEventListener('pointercancel', endLeft);
  leftZone.addEventListener('lostpointercapture', endLeft);

  // ---- Right thumb multi-touch hit-testing (supports rolls A->B->C and simultaneous chords)
  const rightPtrs = new Map(); // pointerId -> padButton entry | null

  const syncButtonVisuals = () => {
    const activeEls = new Set(rightPtrs.values());
    for (const b of padButtons) b.el.classList.toggle('active', activeEls.has(b));
  };

  const hitTestRight = (clientX, clientY) => {
    let best = null;
    let bestScore = Infinity;
    for (const q of geometry().buttons) {
      if (q.b.kind === 'face') {
        const d = Math.hypot(clientX - q.cx, clientY - q.cy);
        if (d <= q.rad && d < bestScore) { bestScore = d; best = q.b; }
      } else {
        const pad = 6;
        if (clientX >= q.left - pad && clientX <= q.right + pad && clientY >= q.top - pad && clientY <= q.bottom + pad) {
          const d = Math.hypot(clientX - q.cx, clientY - q.cy);
          if (d < bestScore) { bestScore = d; best = q.b; }
        }
      }
    }
    return best;
  };

  // hit: what the caller already found under the pointer (pointerdown tests it to decide
  // whether the touch is the pad's at all)
  const updateRightPointer = (e, isDown, hit = hitTestRight(e.clientX, e.clientY)) => {
    const prev = rightPtrs.get(e.pointerId) || null;
    if (prev === hit) return;
    if (hit) { rightPtrs.set(e.pointerId, hit); ptrKinds.set(e.pointerId, e.pointerType); }
    else { rightPtrs.delete(e.pointerId); ptrKinds.delete(e.pointerId); }
    const changed = setSource(`ptr:${e.pointerId}`, hit ? hit.action : null, e.timeStamp);
    if (hit && (isDown || changed)) pulse(8);
    syncButtonVisuals();
  };

  const endRight = (e) => {
    if (!rightPtrs.has(e.pointerId) && !sourceCodes.has(`ptr:${e.pointerId}`)) return;
    rightPtrs.delete(e.pointerId);
    ptrKinds.delete(e.pointerId);
    measureSoon();
    setSource(`ptr:${e.pointerId}`, null, e.timeStamp);
    syncButtonVisuals();
  };

  rightZone.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const hit = hitTestRight(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault();
    try { rightZone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    updateRightPointer(e, true, hit);
  });
  rightZone.addEventListener('pointermove', (e) => {
    if (!rightPtrs.has(e.pointerId) && !e.buttons) return;
    e.preventDefault();
    updateRightPointer(e, false);
  });
  rightZone.addEventListener('pointerup', (e) => { e.preventDefault(); endRight(e); });
  rightZone.addEventListener('pointercancel', (e) => { e.preventDefault(); endRight(e); });
  rightZone.addEventListener('lostpointercapture', endRight);

  // Prevent accidental context menus or selection inside touch zones
  for (const z of [leftZone, rightZone]) {
    z.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---- Touches that ended without a word
  // A touch on the pad or a button is let go when its pointerup, pointercancel or
  // lostpointercapture comes. On an iPhone, none of them sometimes came: the pad stayed down-right
  // after the thumb had lifted, the character crouching until the next fight (ActCadenza issue
  // #1, IMG_2146 and IMG_2147; WebKit has lost pointerups under load before). Not seen in the iOS
  // 18.5 simulator. The touch events list every finger still on the screen, so they are checked
  // as well: with no finger left, no touch is held any more; and where a touch's identifier is its
  // pointer's id (WebKit, idsMatch: seen on the first touches), a held touch that is not in the
  // list has ended. Only pointers that fingers hold are let go: not the Pause button's press, nor a
  // mouse. A new touch of the pad also takes it over (its pointerdown above).
  let downAt = null, idsMatch = null, idsSeen = 0;
  const dropTouch = (pid) => {
    if (pid === leftPtr) clearLeft();
    if (rightPtrs.has(pid)) {
      rightPtrs.delete(pid);
      setSource(`ptr:${pid}`, null, NaN);
      syncButtonVisuals();
      measureSoon();
    }
    ptrKinds.delete(pid);
  };
  const checkTouches = (e) => {
    // the same touch, as a pointer (pointerdown comes first) and as a touch: the same id or not?
    if (e.type === 'touchstart' && downAt && idsMatch === null) {
      for (const c of e.changedTouches) {
        if (Math.abs(c.clientX - downAt.x) > 0.5 || Math.abs(c.clientY - downAt.y) > 0.5) continue;
        if (c.identifier !== downAt.id) idsMatch = false;
        else if (++idsSeen >= 3) idsMatch = true;
        break;
      }
      downAt = null;
    }
    const held = [];
    for (const [pid, kind] of ptrKinds) if (kind === 'touch') held.push(pid);
    if (!held.length) return;
    let gone = held;
    if (e.touches.length) {
      if (idsMatch !== true) return;
      const on = new Set(Array.from(e.touches, (t) => t.identifier));
      gone = held.filter((pid) => !on.has(pid));
    }
    for (const pid of gone) dropTouch(pid);
  };
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && idsMatch === null) downAt = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, { capture: true, passive: true });
  for (const type of ['touchstart', 'touchend', 'touchcancel']) window.addEventListener(type, checkTouches, { capture: true, passive: true });

  // ---- Bluetooth / physical Gamepad auto-hide
  let hasGamepad = false;
  const checkGamepads = () => {
    let connected = false;
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (const p of pads) if (p && p.connected) { connected = true; break; }
    } catch { connected = false; }
    if (connected !== hasGamepad) {
      hasGamepad = connected;
      applyVisualPrefs();
    }
  };
  window.addEventListener('gamepadconnected', checkGamepads);
  window.addEventListener('gamepaddisconnected', checkGamepads);
  // the first check runs below, once applyVisualPrefs and releaseAll exist: with a controller
  // the page can already see, calling it here threw and stopped the game page before it started

  // ---- Apply preferences to DOM / CSS variables
  const listeners = new Set();
  const applyVisualPrefs = () => {
    layoutChanged();
    root.dataset.mode = prefs.mode;
    root.dataset.macros = prefs.macros;
    root.style.setProperty('--tc-scale', String(prefs.scale));
    root.style.setProperty('--tc-opacity', String(prefs.opacity));
    const autoHidden = prefs.visibility === 'auto' && hasGamepad;
    const hidden = prefs.visibility === 'off' || autoHidden;
    root.classList.toggle('tc-hidden', hidden);
    document.body.classList.toggle('tc-overlay-hidden', hidden);
    if (hidden) releaseAll();
    for (const fn of listeners) fn(prefs, { hasGamepad, hidden });
  };

  const releaseAll = () => {
    clearLeft();
    for (const pid of [...rightPtrs.keys()]) {
      rightPtrs.delete(pid);
      setSource(`ptr:${pid}`, null, NaN);
    }
    ptrKinds.clear();
    // Flush any remaining held keys (e.g., Pause pulse)
    for (const id of [...sourceCodes.keys()]) setSource(id, null, NaN);
    syncButtonVisuals();
  };

  // Pause pulse helper: guarantees at least 70 ms (~4 frames) so the game always latches Pause
  let pauseTimer = 0;
  const triggerPause = (timeStamp) => {
    clearTimeout(pauseTimer);
    pulse(10);
    setSource('hud:pause', 'PAUSE', timeStamp);
    pauseTimer = setTimeout(() => {
      pauseTimer = 0;
      setSource('hud:pause', null, NaN);
    }, 75);
  };

  // Release everything whenever focus leaves, tab hides, or an overlay opens
  window.addEventListener('blur', releaseAll);
  window.addEventListener('pagehide', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') releaseAll(); });

  checkGamepads(); // a controller already visible: the overlay starts hidden ('auto')
  applyVisualPrefs();

  return {
    getPrefs: () => ({ ...prefs }),
    setPrefs(patch) {
      prefs = { ...prefs, ...patch };
      saveTouchPrefs(prefs);
      applyVisualPrefs();
    },
    onChange(fn) {
      listeners.add(fn);
      fn(prefs, { hasGamepad, hidden: root.classList.contains('tc-hidden') });
      return () => listeners.delete(fn);
    },
    hasGamepad: () => hasGamepad,
    canVibrate,
    triggerPause,
    releaseAll,
    root,
  };
}
