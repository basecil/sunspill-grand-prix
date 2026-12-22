// Sunspill Grand Prix — an original top-down kart racer, all vector art drawn in code.
// Eight karts, three laps, item boxes, drifting, oil slicks and a podium. No network, no assets.
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');           // cover | race | final | podium (staged real render)
const DEMO = params.get('demo') === '1';   // autopilot drives the player kart (play-test)
const statusEl = document.getElementById('status');

// ---------- deterministic rng (stable scenery + staged shots) ----------
let seed = 20261223;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

// ---------- track: closed Catmull-Rom centreline, whole circuit on one screen ----------
const CTRL = [
  [270, 520], [540, 565], [830, 548], [1045, 465], [1070, 330], [910, 215],
  [730, 275], [560, 205], [435, 285], [300, 245], [210, 390],
];
const ROAD = 96; // asphalt width
const pts = [];
for (let i = 0; i < CTRL.length; i++) {
  const p0 = CTRL[(i + CTRL.length - 1) % CTRL.length], p1 = CTRL[i];
  const p2 = CTRL[(i + 1) % CTRL.length], p3 = CTRL[(i + 2) % CTRL.length];
  for (let j = 0; j < 40; j++) {
    const t = j / 40, t2 = t * t, t3 = t2 * t;
    pts.push([
      0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    ]);
  }
}
const N = pts.length;
const tan = pts.map((p, i) => {
  const q = pts[(i + 1) % N], r = pts[(i + N - 1) % N];
  const dx = q[0] - r[0], dy = q[1] - r[1], m = Math.hypot(dx, dy) || 1;
  return [dx / m, dy / m];
});
const at = (i, lat = 0) => { const k = ((Math.round(i) % N) + N) % N; return [pts[k][0] - tan[k][1] * lat, pts[k][1] + tan[k][0] * lat]; };
const headingAt = i => { const k = ((Math.round(i) % N) + N) % N; return Math.atan2(tan[k][1], tan[k][0]); };
function nearest(x, y, hint) {
  let best = hint, bd = 1e12;
  for (let o = -45; o <= 45; o++) {
    const k = ((hint + o) % N + N) % N;
    const d = (pts[k][0] - x) ** 2 + (pts[k][1] - y) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  return { idx: best, dist: Math.sqrt(bd) };
}
const START = 72;               // start/finish line index on the bottom straight
const ITEM_ROWS = [108, 188, 268, 348, 418]; // item-box rows around the lap

// ---------- racers ----------
const RACERS = [
  { name: 'YOU',  body: '#e63b2e', trim: '#ffd23f', helmet: '#fff3d6', num: 7 },
  { name: 'ZARA', body: '#7b2ff7', trim: '#37e0c8', helmet: '#ffe3f3', num: 3 },
  { name: 'MILO', body: '#1d9bf0', trim: '#ffffff', helmet: '#d9f2ff', num: 5 },
  { name: 'NOVA', body: '#ff8a00', trim: '#26324d', helmet: '#fff0d9', num: 9 },
  { name: 'PIP',  body: '#22b573', trim: '#ffe45e', helmet: '#eaffea', num: 2 },
  { name: 'REX',  body: '#26324d', trim: '#ff4d6d', helmet: '#ffd9e2', num: 8 },
  { name: 'LUNA', body: '#ff4d9d', trim: '#7be0ff', helmet: '#ffffff', num: 4 },
  { name: 'OTIS', body: '#f5c518', trim: '#7a3b12', helmet: '#fff8dc', num: 6 },
];
const ITEMS = ['boost', 'shield', 'oil', 'star'];
const LAPS = 3;

const G = {
  mode: 'count', count: 3.999, time: 0, karts: [], boxes: [], slicks: [], parts: [],
  finished: false, finishOrder: [], msg: '', msgT: 0, muted: false, shake: 0,
};
function makeKart(i) {
  const row = Math.floor(i / 2), col = i % 2;
  const idx = START - 14 - row * 13;
  const [x, y] = at(idx, col === 0 ? -22 : 22);
  return {
    i, ...RACERS[i], x, y, a: headingAt(idx), vx: 0, vy: 0, speed: 0,
    idx: ((idx % N) + N) % N, prog: idx - START, lap: 1, lapStart: 0, bestLap: 0,
    item: null, itemT: 0, boost: 0, shield: 0, star: 0, spin: 0, drift: 0, driftCharge: 0,
    skill: i === 0 ? 1 : 0.86 + rnd() * 0.06, lane: (rnd() - 0.5) * 44, laneT: rnd() * 4,
    done: false, finishTime: 0, aiItemT: 0,
  };
}
function reset() {
  seed = 20261223;
  G.mode = 'count'; G.count = 3.999; G.time = 0; G.finished = false;
  G.finishOrder = []; G.slicks = []; G.parts = []; G.msg = ''; G.msgT = 0;
  G.karts = RACERS.map((_, i) => makeKart(i));
  // shuffle grid order a little, player starts 4th so the pack is visible ahead
  const order = [2, 5, 1, 0, 3, 6, 4, 7];
  G.karts.forEach((k, slot) => { const src = makeKart(order[slot]); Object.assign(k, { x: src.x, y: src.y, a: src.a, idx: src.idx, prog: src.prog }); });
  G.boxes = [];
  for (const r of ITEM_ROWS) for (const lat of [-34, 0, 34]) {
    const [x, y] = at(r, lat); G.boxes.push({ x, y, taken: 0, spin: rnd() * 6 });
  }
  say('Sunspill Grand Prix. Three laps against seven rivals. Get ready!');
}
function say(s) { statusEl.textContent = s; }
function banner(s, t = 2.2) { G.msg = s; G.msgT = t; }

// ---------- sound: tiny WebAudio bleeps, starts on first input ----------
let AC = null, engineOsc = null, engineGain = null;
function audio() {
  if (AC || SHOT) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineGain = AC.createGain();
    engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 60; engineGain.gain.value = 0;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    engineOsc.connect(f).connect(engineGain).connect(AC.destination); engineOsc.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.05) {
  if (!AC || G.muted) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}

// ---------- input: keyboard + mouse ----------
const keys = {};
let mouse = { down: false, x: 640, y: 360 };
addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true; audio();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) e.preventDefault();
  if (e.key.toLowerCase() === 'm') G.muted = !G.muted;
  if (e.key.toLowerCase() === 'r' && G.mode === 'podium') reset();
  if (e.key === 'Enter' && G.mode === 'podium') reset();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
function toGame(e) {
  const r = cv.getBoundingClientRect();
  return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height];
}
cv.addEventListener('pointerdown', e => { audio(); const [x, y] = toGame(e); mouse = { down: true, x, y }; clickUI(x, y); });
cv.addEventListener('pointermove', e => { const [x, y] = toGame(e); mouse.x = x; mouse.y = y; });
addEventListener('pointerup', () => { mouse.down = false; });
const BTN = {
  left: [26, 636, 62, 58], right: [98, 636, 62, 58], item: [1036, 636, 84, 58],
  gas: [1132, 622, 122, 72], mute: [1216, 14, 48, 40], again: [520, 596, 240, 54],
};
const inBtn = (b, x, y) => x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3];
function clickUI(x, y) {
  if (inBtn(BTN.mute, x, y)) G.muted = !G.muted;
  if (G.mode === 'podium' && inBtn(BTN.again, x, y)) reset();
  if (inBtn(BTN.item, x, y)) useItem(G.karts[0]);
}
function playerInput(k) {
  if (DEMO || (SHOT && G.mode === 'race')) return aiInput(k, true);
  let steer = 0, gas = 0, brake = 0;
  if (keys['a'] || keys['arrowleft']) steer -= 1;
  if (keys['d'] || keys['arrowright']) steer += 1;
  if (keys['w'] || keys['arrowup']) gas = 1;
  if (keys['s'] || keys['arrowdown']) brake = 1;
  if (mouse.down) {
    if (inBtn(BTN.left, mouse.x, mouse.y)) steer -= 1;
    else if (inBtn(BTN.right, mouse.x, mouse.y)) steer += 1;
    else if (inBtn(BTN.gas, mouse.x, mouse.y) || inBtn(BTN.item, mouse.x, mouse.y)) gas = 1;
    else { // hold anywhere: drive toward the pointer
      gas = 1;
      steer = clamp(angDiff(Math.atan2(mouse.y - k.y, mouse.x - k.x), k.a) * 2.2, -1, 1);
    }
  }
  return { steer, gas, brake, drift: !!(keys['shift']), item: !!keys[' '] };
}

// ---------- AI: chase a point on the racing line ----------
function aiInput(k, isPlayer = false) {
  k.laneT -= 1 / 60;
  if (k.laneT <= 0) { k.laneT = 2 + rnd() * 3; k.lane = (rnd() - 0.5) * 46; }
  const look = 26 + Math.abs(k.speed) * 0.16;
  const [tx, ty] = at(k.idx + look, k.lane);
  const want = Math.atan2(ty - k.y, tx - k.x);
  const steer = clamp(angDiff(want, k.a) * 2.4, -1, 1);
  const curve = Math.abs(angDiff(headingAt(k.idx + 42), headingAt(k.idx)));
  let gas = curve > 0.85 && k.speed > 150 ? 0.25 : 1;
  if (isPlayer) gas = 1;
  return { steer, gas, brake: 0, drift: Math.abs(steer) > 0.85 && k.speed > 170, item: false };
}

// ---------- items ----------
function useItem(k) {
  if (!k.item || G.mode !== 'race' || k.spin > 0) return;
  const it = k.item; k.item = null;
  if (it === 'boost') { k.boost = 2.1; if (k.i === 0) { banner('ROCKET BOOST!'); beep(880, 0.25, 'sawtooth', 0.06); } }
  if (it === 'shield') { k.shield = 6; if (k.i === 0) { banner('BUBBLE SHIELD UP'); beep(660, 0.2, 'sine', 0.07); } }
  if (it === 'star') { k.star = 4; k.boost = Math.max(k.boost, 3.2); if (k.i === 0) { banner('STAR POWER!'); beep(1174, 0.3, 'square', 0.06); } }
  if (it === 'oil') {
    G.slicks.push({ x: k.x - Math.cos(k.a) * 30, y: k.y - Math.sin(k.a) * 30, t: 14, owner: k.i });
    if (k.i === 0) { banner('OIL SLICK DROPPED'); beep(330, 0.18, 'sine', 0.06); }
  }
}
function burst(x, y, color, n, spd = 90, life = 0.7, size = 4, grav = 0) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, s = spd * (0.3 + rnd() * 0.9);
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: life * (0.5 + rnd()), color, size: size * (0.6 + rnd()), grav });
  }
}

// ---------- simulation ----------
function stepKart(k, inp, dt) {
  const near = nearest(k.x, k.y, k.idx);
  let dIdx = near.idx - k.idx;
  if (dIdx > N / 2) dIdx -= N; if (dIdx < -N / 2) dIdx += N;
  if (Math.abs(dIdx) < 60) k.prog += dIdx;
  k.idx = near.idx;
  const offRoad = near.dist > ROAD / 2 - 4;
  k.offRoad = offRoad;

  if (k.spin > 0) {
    k.spin -= dt; k.a += dt * 11; k.speed = lerp(k.speed, 0, dt * 3);
  } else {
    const maxSpd = (k.boost > 0 || k.star > 0 ? 345 : 252) * (k.i === 0 ? 1 : k.skill) * (offRoad && k.star <= 0 ? 0.42 : 1);
    if (inp.gas) k.speed += (k.boost > 0 ? 330 : 215) * dt;
    else k.speed -= 130 * dt;
    if (inp.brake) k.speed -= 320 * dt;
    k.speed = clamp(k.speed, -70, maxSpd);
    if (!inp.gas && k.speed < 0 && !inp.brake) k.speed = Math.min(0, k.speed + 200 * dt);
    const grip = clamp(Math.abs(k.speed) / 120, 0, 1);
    const drifting = inp.drift && Math.abs(inp.steer) > 0.3 && k.speed > 130;
    k.a += inp.steer * (drifting ? 3.1 : 2.35) * grip * dt * (k.speed < 0 ? -1 : 1);
    if (drifting) {
      k.driftCharge = Math.min(1.6, k.driftCharge + dt);
      if (rnd() < 0.75) G.parts.push({ x: k.x - Math.cos(k.a) * 16, y: k.y - Math.sin(k.a) * 16, vx: (rnd() - 0.5) * 40, vy: (rnd() - 0.5) * 40, t: 0.55, color: k.driftCharge > 0.9 ? '#ffb02e' : '#e8f2ff', size: 5 + rnd() * 5, grav: 0 });
    } else if (k.driftCharge > 0.55) {
      k.boost = Math.max(k.boost, 0.8 + k.driftCharge * 0.5); k.driftCharge = 0;
      if (k.i === 0) beep(990, 0.15, 'sawtooth', 0.04);
    } else k.driftCharge = Math.max(0, k.driftCharge - dt * 2);
    k.drift = drifting ? inp.steer : 0;
  }
  k.boost = Math.max(0, k.boost - dt); k.shield = Math.max(0, k.shield - dt); k.star = Math.max(0, k.star - dt);
  const slip = k.drift ? 0.38 : 0.12;
  const dirA = k.a + k.drift * slip;
  k.x += Math.cos(dirA) * k.speed * dt;
  k.y += Math.sin(dirA) * k.speed * dt;
  k.x = clamp(k.x, 24, W - 24); k.y = clamp(k.y, 24, H - 24);
  if ((k.boost > 0 || k.star > 0) && rnd() < 0.9) {
    G.parts.push({ x: k.x - Math.cos(k.a) * 24, y: k.y - Math.sin(k.a) * 24, vx: -Math.cos(k.a) * 120 + (rnd() - 0.5) * 50, vy: -Math.sin(k.a) * 120 + (rnd() - 0.5) * 50, t: 0.32, color: k.star > 0 ? '#ffe45e' : (rnd() < 0.5 ? '#ff7b1c' : '#ffd23f'), size: 6 + rnd() * 7, grav: 0 });
  }
  if (offRoad && Math.abs(k.speed) > 60 && rnd() < 0.5) {
    G.parts.push({ x: k.x, y: k.y + 8, vx: (rnd() - 0.5) * 60, vy: (rnd() - 0.5) * 60, t: 0.5, color: '#7fae4c', size: 4 + rnd() * 4, grav: 0 });
  }
  // item boxes
  for (const b of G.boxes) {
    if (b.taken > 0) continue;
    if ((b.x - k.x) ** 2 + (b.y - k.y) ** 2 < 30 ** 2 && !k.item) {
      b.taken = 6; k.item = ITEMS[Math.floor(rnd() * ITEMS.length)]; k.aiItemT = 1 + rnd() * 2.5;
      burst(b.x, b.y, '#7be0ff', 12, 110, 0.5, 4);
      if (k.i === 0) { banner('ITEM: ' + k.item.toUpperCase() + '  —  SPACE TO USE', 1.6); beep(1046, 0.14, 'square', 0.05); }
    }
  }
  // oil slicks
  for (const s of G.slicks) {
    if (s.owner === k.i && G.time - (s.born || 0) < 1) continue;
    if ((s.x - k.x) ** 2 + (s.y - k.y) ** 2 < 26 ** 2 && k.spin <= 0 && Math.abs(k.speed) > 40) {
      if (k.shield > 0 || k.star > 0) { s.t = 0; if (k.i === 0) banner('SHIELD BLOCKED THE OIL!'); }
      else { k.spin = 1.15; s.t = 0; burst(k.x, k.y, '#2b2b3a', 14, 90, 0.6, 5); if (k.i === 0) { banner('OIL! YOU SPUN OUT'); beep(196, 0.35, 'sawtooth', 0.06); G.shake = 0.35; } }
    }
  }
  // laps: progress is unwrapped centreline steps from the start line
  const lapNow = Math.floor(k.prog / N) + 1;
  if (lapNow > k.lap && !k.done) {
    const lt = G.time - k.lapStart; k.lapStart = G.time;
    if (k.lap >= 1 && lt > 5) k.bestLap = k.bestLap ? Math.min(k.bestLap, lt) : lt;
    k.lap = lapNow;
    if (k.i === 0) {
      if (lapNow === LAPS) { banner('FINAL LAP!', 2.4); beep(784, 0.2); setTimeout(() => beep(1046, 0.3), 160); }
      else if (lapNow < LAPS) banner('LAP ' + lapNow + ' / ' + LAPS, 1.8);
      say('Lap ' + Math.min(lapNow, LAPS) + ' of ' + LAPS + ', position ' + positionOf(0) + ' of 8.');
    }
  }
  if (!k.done && k.prog >= LAPS * N) {
    k.done = true; k.finishTime = G.time; G.finishOrder.push(k.i);
    burst(k.x, k.y, k.trim, 30, 160, 1, 5);
    if (k.i === 0) finishRace();
  }
}
function positionOf(i) {
  const sorted = [...G.karts].sort((a, b) => (b.done ? 1e9 - b.finishTime : b.prog) - (a.done ? 1e9 - a.finishTime : a.prog));
  return sorted.findIndex(k => k.i === i) + 1;
}
function standings() {
  return [...G.karts].sort((a, b) => (b.done ? 1e9 - b.finishTime : b.prog) - (a.done ? 1e9 - a.finishTime : a.prog));
}
function finishRace() {
  G.mode = 'podium'; G.finished = true;
  const pos = positionOf(0);
  say('Finished ' + pos + ' of 8 in ' + fmtTime(G.time) + '. Press R to race again.');
  beep(659, 0.18); setTimeout(() => beep(784, 0.18), 170); setTimeout(() => beep(1046, 0.4), 340);
  for (let i = 0; i < 5; i++) burst(240 + i * 200, 140 + (i % 2) * 60, ['#ff4d6d', '#ffd23f', '#37e0c8', '#7b2ff7', '#ff8a00'][i], 42, 210, 1.5, 5, 190);
}
const fmtTime = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); };

function update(dt) {
  G.msgT = Math.max(0, G.msgT - dt);
  G.shake = Math.max(0, G.shake - dt);
  for (const p of G.parts) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.grav || 0) * dt; }
  G.parts = G.parts.filter(p => p.t > 0);
  for (const b of G.boxes) { b.taken = Math.max(0, b.taken - dt); b.spin += dt * 2.4; }
  for (const s of G.slicks) { if (!s.born) s.born = G.time; s.t -= dt; }
  G.slicks = G.slicks.filter(s => s.t > 0);
  if (G.mode === 'count') {
    const before = Math.ceil(G.count);
    G.count -= dt;
    if (Math.ceil(G.count) !== before && G.count > 0) beep(440, 0.14);
    if (G.count <= 0) { G.mode = 'race'; banner('GO!', 1.1); beep(880, 0.4, 'square', 0.07); }
    return;
  }
  if (G.mode !== 'race') return;
  G.time += dt;
  // gentle rubber-banding keeps the pack in frame and the race honest
  const lead = Math.max(...G.karts.map(k => k.prog));
  for (const k of G.karts) {
    let inp;
    if (k.i === 0) inp = playerInput(k);
    else {
      inp = aiInput(k);
      const gap = lead - k.prog;
      if (gap > 260) inp.gas = 1;
      if (k.prog - G.karts[0].prog > 190) inp.gas = Math.min(inp.gas, 0.5); // leaders ease off: pack stays in frame
      k.aiItemT -= dt;
      if (k.item && k.aiItemT <= 0) useItem(k);
    }
    if (inp.item && k.i === 0) useItem(k);
    stepKart(k, inp, dt);
  }
  // kart-vs-kart bumps
  for (let i = 0; i < G.karts.length; i++) for (let j = i + 1; j < G.karts.length; j++) {
    const a = G.karts[i], b = G.karts[j];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0.01 && d < 34) {
      const push = (34 - d) / 2, ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
      const rel = (a.speed - b.speed) * 0.35;
      a.speed -= rel; b.speed += rel;
      if (a.star > 0 && b.spin <= 0) { b.spin = 0.9; burst(b.x, b.y, '#ffe45e', 16, 120, 0.6, 5); }
      if (b.star > 0 && a.spin <= 0) { a.spin = 0.9; burst(a.x, a.y, '#ffe45e', 16, 120, 0.6, 5); }
      if ((a.i === 0 || b.i === 0) && Math.abs(rel) > 26) { beep(150, 0.1, 'square', 0.045); G.shake = Math.max(G.shake, 0.14); }
    }
  }
  if (AC && engineGain) {
    const p = G.karts[0];
    engineOsc.frequency.value = 55 + Math.abs(p.speed) * 0.55 + (p.boost > 0 ? 40 : 0);
    engineGain.gain.value = G.muted ? 0 : 0.016;
  }
}

// ---------- scenery (precomputed, deterministic) ----------
const trees = [], flowers = [], tufts = [];
{
  let guard = 0;
  while (trees.length < 46 && guard++ < 4000) {
    const x = 30 + rnd() * (W - 60), y = 36 + rnd() * (H - 72);
    if (pts.some(p => (p[0] - x) ** 2 + (p[1] - y) ** 2 < 86 ** 2)) continue;
    if ((x - 640) ** 2 / 190 ** 2 + (y - 420) ** 2 / 82 ** 2 < 1.25) continue; // keep the lake clear
    trees.push({ x, y, r: 13 + rnd() * 13, hue: rnd() });
  }
  for (let i = 0; i < 260; i++) flowers.push({ x: rnd() * W, y: rnd() * H, c: ['#ffd9ec', '#fff3a6', '#ffffff', '#ffb3c7'][i % 4] });
  for (let i = 0; i < 180; i++) tufts.push({ x: rnd() * W, y: rnd() * H, a: rnd() * 3 });
}
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function pathOf(list) { ctx.beginPath(); list.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); }
function strokeTrack(width, style, dash) {
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = style; ctx.lineWidth = width; if (dash) ctx.setLineDash(dash);
  pathOf(pts); ctx.stroke(); ctx.restore();
}
function drawScenery() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#4da34a'); g.addColorStop(0.55, '#3d9240'); g.addColorStop(1, '#2f7d38');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // mown stripes
  ctx.save(); ctx.globalAlpha = 0.07; ctx.fillStyle = '#ffffff';
  for (let x = -H; x < W; x += 128) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + 64, H); ctx.lineTo(x + 64 + H * 0.4, 0); ctx.lineTo(x + H * 0.4, 0); ctx.closePath(); ctx.fill(); }
  ctx.restore();
  for (const t of tufts) {
    ctx.strokeStyle = 'rgba(20,70,25,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(t.x, t.y); ctx.lineTo(t.x + Math.cos(t.a) * 7, t.y - 6); ctx.stroke();
  }
  for (const f of flowers) { ctx.fillStyle = f.c; ctx.beginPath(); ctx.arc(f.x, f.y, 2.4, 0, 7); ctx.fill(); }
  // infield lake with a tiny island + bridge of stepping stones
  ctx.save();
  ctx.fillStyle = '#e8d9a0'; ctx.beginPath(); ctx.ellipse(640, 420, 196, 82, 0, 0, 7); ctx.fill();
  const lg = ctx.createRadialGradient(590, 395, 30, 640, 420, 210);
  lg.addColorStop(0, '#5ec8e6'); lg.addColorStop(1, '#1d7fb8');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.ellipse(640, 420, 184, 72, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3;
  for (const [x, y, r] of [[560, 405, 34], [700, 442, 44], [640, 386, 24]]) {
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.32, 0, 0.3, 2.6); ctx.stroke();
  }
  ctx.fillStyle = '#57a64b'; ctx.beginPath(); ctx.ellipse(640, 420, 52, 25, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#c9b18a';
  for (const x of [520, 556, 724, 760]) { ctx.beginPath(); ctx.ellipse(x, 420, 15, 8, 0, 0, 7); ctx.fill(); }
  ctx.restore();
  drawTree(640, 412, 20, 0.4);
  // start/finish grandstand + tents along the home straight
  ctx.save(); ctx.translate(268, 654); ctx.scale(0.88, 0.9); ctx.translate(-268, -654); drawGrandstand(268, 654); ctx.restore();
  drawTent(330, 462, '#ff4d6d'); drawTent(948, 452, '#1d9bf0');
  drawTent(1018, 102, '#ffb02e'); drawTent(1146, 128, '#22b573');
  // sun, clouds and bunting fill the sky strip
  ctx.fillStyle = '#ffd93b'; ctx.beginPath(); ctx.arc(1186, 52, 30, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,217,59,0.35)'; ctx.beginPath(); ctx.arc(1186, 52, 44, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  for (const [cx, cy, s2] of [[420, 52, 1], [640, 36, 0.8], [880, 58, 1.1]]) {
    for (const [ox, oy, r] of [[-34, 6, 20], [0, -6, 27], [36, 7, 21]]) {
      ctx.beginPath(); ctx.arc(cx + ox * s2, cy + oy * s2, r * s2, 0, 7); ctx.fill();
    }
  }
  const bunt = ['#ff4d6d', '#ffd23f', '#37e0c8', '#7b2ff7', '#ff8a00'];
  for (let i = 0; i < 26; i++) {
    const x = 330 + i * 25, y = 96 + Math.sin(i / 25 * Math.PI) * 16;
    ctx.fillStyle = bunt[i % 5];
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20, y + 2); ctx.lineTo(x + 10, y + 20); ctx.closePath(); ctx.fill();
  }
  for (const t of trees) drawTree(t.x, t.y, t.r, t.hue);
}
function drawTree(x, y, r, hue) {
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(x + 5, y + r * 0.72, r * 0.95, r * 0.34, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#6b4423'; ctx.fillRect(x - 3, y + r * 0.3, 6, r * 0.55);
  const greens = ['#1e6b2e', '#27823a', '#35a04a'];
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = greens[(i + Math.floor(hue * 3)) % 3];
    ctx.beginPath(); ctx.arc(x + (i - 1) * r * 0.42, y - (i === 1 ? r * 0.34 : 0), r * (i === 1 ? 0.78 : 0.6), 0, 7); ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,190,0.35)';
  ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.55, r * 0.3, 0, 7); ctx.fill();
}
function drawTent(x, y, color) {
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(x + 4, y + 20, 40, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff7e8'; ctx.beginPath(); ctx.moveTo(x - 38, y + 20); ctx.lineTo(x, y - 30); ctx.lineTo(x + 38, y + 20); ctx.closePath(); ctx.fill();
  ctx.fillStyle = color;
  for (const o of [-26, -9, 9]) { ctx.beginPath(); ctx.moveTo(x + o, y + 20); ctx.lineTo(x + o * 0.32, y - 30 + Math.abs(o) * 0.55); ctx.lineTo(x + o + 11, y + 20); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = '#26324d'; ctx.beginPath(); ctx.moveTo(x - 9, y + 20); ctx.lineTo(x, y - 2); ctx.lineTo(x + 9, y + 20); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#26324d'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x, y - 30); ctx.lineTo(x, y - 44); ctx.stroke();
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y - 44); ctx.lineTo(x + 16, y - 39); ctx.lineTo(x, y - 34); ctx.closePath(); ctx.fill();
}
function drawGrandstand(x, y) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.22)'; rr(-118, -6, 244, 52, 8); ctx.fill();
  ctx.fillStyle = '#e9edf5'; rr(-122, -34, 244, 76, 8); ctx.fill();
  ctx.fillStyle = '#26324d'; rr(-122, -34, 244, 20, 8); ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('★ SUNSPILL GP ★', 0, -20);
  const crowd = ['#ff4d6d', '#ffd23f', '#37e0c8', '#7b2ff7', '#ff8a00', '#1d9bf0', '#ffffff'];
  let s = 7; const cr = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let row = 0; row < 3; row++) for (let i = 0; i < 26; i++) {
    ctx.fillStyle = crowd[Math.floor(cr() * crowd.length)];
    ctx.beginPath(); ctx.arc(-108 + i * 8.6 + (row % 2) * 4, 2 + row * 13, 3.6, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function drawTrack() {
  strokeTrack(ROAD + 26, 'rgba(0,0,0,0.20)');                    // soft shadow bed
  strokeTrack(ROAD + 16, '#e8e2d2');                              // apron
  // red/white kerbs: dashed fat stroke under the asphalt edge
  strokeTrack(ROAD + 12, '#d7263d', [26, 26]);
  ctx.save(); ctx.lineDashOffset = 26; strokeTrack(ROAD + 12, '#f7f7f7', [26, 26]); ctx.restore();
  const ag = ctx.createLinearGradient(0, 0, W, H);
  ag.addColorStop(0, '#4a4f5e'); ag.addColorStop(0.5, '#3c404e'); ag.addColorStop(1, '#333845');
  strokeTrack(ROAD, ag);
  // worn racing line + centre dashes
  strokeTrack(ROAD * 0.62, 'rgba(255,255,255,0.05)');
  strokeTrack(5, 'rgba(255,255,255,0.75)', [30, 34]);
  // edge lines
  for (const lat of [-ROAD / 2 + 5, ROAD / 2 - 5]) {
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';
    pathOf(pts.map((_, i) => at(i, lat))); ctx.stroke(); ctx.restore();
  }
  // start/finish checker strip
  ctx.save();
  const [sx, sy] = at(START), a = headingAt(START);
  ctx.translate(sx, sy); ctx.rotate(a);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 3; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#14161d' : '#ffffff';
    ctx.fillRect(-9 + c * 6, -ROAD / 2 + r * (ROAD / 8), 6, ROAD / 8);
  }
  ctx.restore();
  // grid slots
  ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 3;
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2), col = slot % 2;
    const idx = START - 14 - row * 13, [x, y] = at(idx, col === 0 ? -22 : 22);
    ctx.save(); ctx.translate(x, y); ctx.rotate(headingAt(idx));
    ctx.strokeRect(-24, -17, 48, 34); ctx.restore();
  }
  ctx.restore();
  // corner tire stacks
  for (const idx of [128, 196, 262, 336, 408]) {
    for (const lat of [-ROAD / 2 - 16, ROAD / 2 + 16]) {
      const [x, y] = at(idx, lat);
      for (let sIdx = 0; sIdx < 3; sIdx++) {
        ctx.fillStyle = sIdx % 2 ? '#f2f2f2' : '#d7263d';
        ctx.beginPath(); ctx.ellipse(x, y - sIdx * 6, 13, 7, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#2b2f3a'; ctx.beginPath(); ctx.ellipse(x, y - sIdx * 6, 6, 3.4, 0, 0, 7); ctx.fill();
      }
    }
  }
  // start gantry banner over the line
  const [gx, gy] = at(START);
  ctx.save(); ctx.translate(gx, gy); ctx.rotate(headingAt(START));
  ctx.fillStyle = '#26324d'; ctx.fillRect(-4, -ROAD / 2 - 26, 8, 22); ctx.fillRect(-4, ROAD / 2 + 4, 8, 22);
  ctx.restore();
  ctx.save(); ctx.translate(gx, gy - ROAD / 2 - 34);
  ctx.fillStyle = '#141c30'; rr(-104, -17, 208, 34, 9); ctx.fill();
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2.5; rr(-104, -17, 208, 34, 9); ctx.stroke();
  ctx.fillStyle = '#ffffff'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('🏁 START · FINISH', 0, 7);
  ctx.restore();
}
function drawBoxesAndSlicks(now) {
  for (const s of G.slicks) {
    ctx.save(); ctx.globalAlpha = clamp(s.t / 2, 0, 1) * 0.85;
    ctx.fillStyle = '#17171f'; ctx.beginPath(); ctx.ellipse(s.x, s.y, 24, 15, 0.4, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(140,90,255,0.5)'; ctx.beginPath(); ctx.ellipse(s.x - 6, s.y - 4, 11, 5, 0.4, 0, 7); ctx.fill();
    ctx.restore();
  }
  for (const b of G.boxes) {
    if (b.taken > 0) continue;
    const bob = Math.sin(now * 3 + b.spin) * 3;
    ctx.save(); ctx.translate(b.x, b.y + bob);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 16 - bob, 17, 6, 0, 0, 7); ctx.fill();
    const g = ctx.createLinearGradient(-15, -15, 15, 15);
    g.addColorStop(0, '#7be0ff'); g.addColorStop(0.55, '#2f7bff'); g.addColorStop(1, '#7b2ff7');
    ctx.fillStyle = g; rr(-16, -16, 32, 32, 8); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; rr(-16, -16, 32, 32, 8); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('?', 0, 9);
    ctx.restore();
  }
}

// ---------- karts ----------
function drawKart(k, now) {
  ctx.save(); ctx.translate(k.x, k.y);
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath(); ctx.ellipse(4, 9, 27, 15, k.a, 0, 7); ctx.fill();
  ctx.rotate(k.a + (k.drift ? k.drift * 0.30 : 0));
  if (k.star > 0) {
    ctx.save(); ctx.globalAlpha = 0.35 + 0.2 * Math.sin(now * 14);
    ctx.fillStyle = '#ffe45e'; ctx.beginPath(); ctx.arc(0, 0, 34, 0, 7); ctx.fill(); ctx.restore();
  }
  // wheels
  ctx.fillStyle = '#15171e';
  for (const [wx, wy] of [[15, -17], [15, 17], [-16, -18], [-16, 18]]) { rr(wx - 8, wy - 5.5, 16, 11, 4); ctx.fill(); }
  ctx.fillStyle = '#cfd6e4';
  for (const [wx, wy] of [[15, -17], [15, 17], [-16, -18], [-16, 18]]) { ctx.beginPath(); ctx.arc(wx, wy, 3.4, 0, 7); ctx.fill(); }
  // body: nose, side pods, rear wing
  const bg = ctx.createLinearGradient(-24, 0, 26, 0);
  bg.addColorStop(0, k.body); bg.addColorStop(1, '#ffffff55');
  ctx.fillStyle = k.body;
  ctx.beginPath();
  ctx.moveTo(27, 0); ctx.quadraticCurveTo(24, -11, 10, -13); ctx.lineTo(-14, -15);
  ctx.quadraticCurveTo(-25, -14, -25, -6); ctx.lineTo(-25, 6);
  ctx.quadraticCurveTo(-25, 14, -14, 15); ctx.lineTo(10, 13);
  ctx.quadraticCurveTo(24, 11, 27, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath(); ctx.ellipse(12, -5, 13, 5, -0.25, 0, 7); ctx.fill();
  ctx.fillStyle = k.trim;
  ctx.beginPath(); ctx.moveTo(27, 0); ctx.lineTo(12, -6); ctx.lineTo(12, 6); ctx.closePath(); ctx.fill(); // nose stripe
  rr(-27, -19, 7, 38, 3); ctx.fill(); // rear wing
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; rr(-13, -11, 20, 22, 7); ctx.fill(); // seat
  // driver: suit shoulders + helmet with visor
  ctx.fillStyle = k.trim; ctx.beginPath(); ctx.ellipse(-3, 0, 10, 11, 0, 0, 7); ctx.fill();
  ctx.fillStyle = k.helmet; ctx.beginPath(); ctx.arc(1, 0, 9.5, 0, 7); ctx.fill();
  ctx.strokeStyle = k.body; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(1, 0, 8, -2.4, 2.4); ctx.stroke();
  ctx.fillStyle = '#141c30'; rr(4, -6.5, 7, 13, 3.5); ctx.fill(); // visor
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(-2, -4, 3, 0, 7); ctx.fill();
  // number roundel
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(-17, 0, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#141c30'; ctx.font = '900 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(k.num), -17, 4);
  ctx.restore();
  if (k.shield > 0) {
    ctx.save(); ctx.globalAlpha = 0.5 + 0.18 * Math.sin(now * 6);
    ctx.strokeStyle = '#7be0ff'; ctx.lineWidth = 3.5;
    ctx.fillStyle = 'rgba(123,224,255,0.16)';
    ctx.beginPath(); ctx.arc(k.x, k.y, 33, 0, 7); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  if (k.spin > 0) {
    ctx.fillStyle = '#ffd23f'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('✦ ✦ ✦', k.x, k.y - 34);
  }
  // name tag (player gets a bouncing marker)
  ctx.save(); ctx.textAlign = 'center';
  if (k.i === 0) {
    const bob = Math.sin(now * 5) * 3;
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.moveTo(k.x - 10, k.y - 44 + bob); ctx.lineTo(k.x + 10, k.y - 44 + bob); ctx.lineTo(k.x, k.y - 30 + bob); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#141c30'; ctx.lineWidth = 2; ctx.stroke();
  }
  if (k.i === 0) {
    ctx.font = '900 13px system-ui, sans-serif';
    const wdt = ctx.measureText(k.name).width + 14;
    ctx.fillStyle = '#e63b2e';
    rr(k.x - wdt / 2, k.y - 66, wdt, 19, 9); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(k.name, k.x, k.y - 52);
  }
  ctx.restore();
}

// ---------- HUD ----------
function panel(x, y, w, h, alpha = 0.82) {
  ctx.save(); ctx.fillStyle = `rgba(13,19,34,${alpha})`; rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2; rr(x, y, w, h, 14); ctx.stroke(); ctx.restore();
}
const ITEM_ICON = { boost: '🚀', shield: '🫧', oil: '🛢️', star: '⭐' };
function drawHUD(now) {
  const p = G.karts[0], pos = positionOf(0);
  // title chip
  panel(14, 12, 292, 56);
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffd23f'; ctx.font = '900 23px system-ui, sans-serif';
  ctx.fillText('☀ SUNSPILL GP', 30, 40);
  ctx.fillStyle = '#cfe3ff'; ctx.font = '700 13.5px system-ui, sans-serif';
  ctx.fillText('8 karts · 3 laps · items & drifting', 30, 60);
  // big lap / position centre-top
  panel(472, 10, 336, 72);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText('LAP ' + clamp(p.lap, 1, LAPS) + '/' + LAPS, 578, 58);
  ctx.fillStyle = pos === 1 ? '#ffd23f' : '#7be0ff';
  ctx.fillText(pos + (pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'), 728, 58);
  ctx.fillStyle = '#9fb6d9'; ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('POSITION', 728, 76);
  // timer + best lap
  panel(824, 12, 196, 56);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '900 25px system-ui, sans-serif';
  ctx.fillText(fmtTime(G.time), 922, 40);
  ctx.fillStyle = '#9fb6d9'; ctx.font = '700 12.5px system-ui, sans-serif';
  ctx.fillText(p.bestLap ? 'BEST LAP ' + fmtTime(p.bestLap) : 'RACE TIME', 922, 60);
  // mute button
  panel(BTN.mute[0], BTN.mute[1], BTN.mute[2], BTN.mute[3]);
  ctx.font = '20px system-ui, sans-serif'; ctx.fillText(G.muted ? '🔇' : '🔊', BTN.mute[0] + 24, BTN.mute[1] + 28);
  // standings tower, left
  panel(14, 80, 168, 252);
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffd23f'; ctx.font = '900 15px system-ui, sans-serif';
  ctx.fillText('STANDINGS', 28, 104);
  standings().forEach((k, r) => {
    const y = 128 + r * 26;
    if (k.i === 0) { ctx.fillStyle = 'rgba(230,59,46,0.85)'; rr(22, y - 17, 152, 23, 7); ctx.fill(); }
    ctx.fillStyle = k.body; ctx.beginPath(); ctx.arc(38, y - 5, 8, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 15px system-ui, sans-serif';
    ctx.fillText((r + 1) + '  ' + k.name, 52, y);
    ctx.fillStyle = '#9fb6d9'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(k.done ? '🏁' : 'L' + clamp(k.lap, 1, LAPS), 168, y); ctx.textAlign = 'left';
  });
  // minimap, bottom-left above touch buttons
  panel(14, 468, 154, 130, 0.72);
  ctx.save(); ctx.translate(19, 474); ctx.scale(144 / W, 118 / H);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 26; ctx.lineJoin = 'round';
  pathOf(pts); ctx.stroke();
  for (const k of G.karts) {
    ctx.fillStyle = k.body; ctx.beginPath(); ctx.arc(k.x, k.y, k.i === 0 ? 34 : 26, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 10; ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#9fb6d9'; ctx.font = '800 11px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('TRACK MAP', 26, 486);
  // item slot + speed, bottom-right
  panel(1036, 528, 230, 92);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#9fb6d9'; ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('ITEM — SPACE', 1094, 548);
  ctx.fillStyle = p.item ? 'rgba(123,224,255,0.25)' : 'rgba(255,255,255,0.08)';
  rr(1062, 556, 64, 54, 12); ctx.fill();
  ctx.strokeStyle = p.item ? '#7be0ff' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2.5; rr(1062, 556, 64, 54, 12); ctx.stroke();
  ctx.font = '34px system-ui, sans-serif';
  ctx.fillText(p.item ? ITEM_ICON[p.item] : '·', 1094, 596);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText(String(Math.round(Math.abs(p.speed) * 0.62)), 1196, 590);
  ctx.fillStyle = '#9fb6d9'; ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('KM/H', 1196, 608);
  if (p.driftCharge > 0.1) {
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; rr(1048, 612, 206, 8, 4); ctx.fill();
    ctx.fillStyle = p.driftCharge > 0.9 ? '#ffb02e' : '#7be0ff';
    rr(1048, 612, 206 * clamp(p.driftCharge / 1.2, 0, 1), 8, 4); ctx.fill();
  }
  // touch / mouse buttons
  const btn = (b, label, sub) => {
    panel(b[0], b[1], b[2], b[3], mouse.down && inBtn(b, mouse.x, mouse.y) ? 0.95 : 0.66);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = '900 21px system-ui, sans-serif';
    ctx.fillText(label, b[0] + b[2] / 2, b[1] + b[3] / 2 + (sub ? 0 : 7));
    if (sub) { ctx.fillStyle = '#9fb6d9'; ctx.font = '700 10.5px system-ui, sans-serif'; ctx.fillText(sub, b[0] + b[2] / 2, b[1] + b[3] - 9); }
  };
  btn(BTN.left, '◀', 'STEER'); btn(BTN.right, '▶', 'STEER');
  btn(BTN.item, 'ITEM', 'SPACE'); btn(BTN.gas, 'GAS ▲', 'HOLD');
  // controls strip, bottom-centre
  panel(478, 676, 452, 34, 0.62);
  ctx.textAlign = 'center'; ctx.fillStyle = '#e8f2ff'; ctx.font = '700 14.5px system-ui, sans-serif';
  ctx.fillText('WASD drive · SHIFT drift · SPACE item · hold mouse to steer', 704, 698);
  // banner message
  if (G.msgT > 0 && G.mode === 'race') {
    ctx.save(); ctx.globalAlpha = clamp(G.msgT, 0, 1);
    ctx.font = '900 44px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(13,19,34,0.9)';
    ctx.strokeText(G.msg, 640, 168); ctx.fillStyle = '#ffd23f'; ctx.fillText(G.msg, 640, 168);
    ctx.restore();
  }
  if (G.mode === 'count') {
    const n = Math.ceil(G.count);
    ctx.save(); ctx.textAlign = 'center';
    ctx.font = '900 88px system-ui, sans-serif';
    ctx.lineWidth = 18; ctx.strokeStyle = 'rgba(13,19,34,0.92)';
    const label = n >= 1 ? String(n) : 'GO!';
    ctx.strokeText(label, 640, 306); ctx.fillStyle = n === 1 ? '#37e07a' : '#ffd23f';
    ctx.fillText(label, 640, 306);
    ctx.font = '900 25px system-ui, sans-serif'; ctx.lineWidth = 7;
    ctx.strokeText('ON THE GRID — 8 KARTS, 3 LAPS', 640, 340);
    ctx.fillStyle = '#ffffff'; ctx.fillText('ON THE GRID — 8 KARTS, 3 LAPS', 640, 340);
    ctx.restore();
  }
}
function drawPodium(now) {
  ctx.save(); ctx.fillStyle = 'rgba(10,16,30,0.66)'; ctx.fillRect(0, 0, W, H);
  panel(330, 66, 620, 584, 0.94);
  const order = standings(), pos = positionOf(0);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f'; ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillText(pos === 1 ? '🏆 YOU WIN!' : '🏁 FINISH — ' + pos + (pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th') + ' PLACE', 640, 128);
  ctx.fillStyle = '#cfe3ff'; ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillText('Sunspill Grand Prix · your time ' + fmtTime(G.time) + (G.karts[0].bestLap ? ' · best lap ' + fmtTime(G.karts[0].bestLap) : ''), 640, 156);
  // podium blocks for top 3
  const blocks = [[1, 500, 300], [0, 640, 262], [2, 780, 330]];
  for (const [rank, cx, top] of blocks) {
    const k = order[rank]; if (!k) continue;
    ctx.fillStyle = rank === 0 ? '#f5c518' : rank === 1 ? '#c9d4e6' : '#e09a5a';
    rr(cx - 62, top, 124, 452 - top, 8); ctx.fill();
    ctx.fillStyle = '#141c30'; ctx.font = '900 44px system-ui, sans-serif';
    ctx.fillText(String(rank + 1), cx, top + 52);
    const saved = { x: k.x, y: k.y, a: k.a };
    k.x = cx; k.y = top - 30; k.a = Math.sin(now * 3 + rank) * 0.10;
    drawKart(k, now);
    Object.assign(k, saved);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 19px system-ui, sans-serif';
    ctx.fillText(k.name, cx, top - 76);
  }
  // full results
  ctx.textAlign = 'left'; ctx.font = '800 16.5px system-ui, sans-serif';
  order.forEach((k, r) => {
    const x = r < 4 ? 392 : 672, y = 492 + (r % 4) * 26;
    ctx.fillStyle = k.body; ctx.beginPath(); ctx.arc(x, y - 5, 8, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = k.i === 0 ? '#ffd23f' : '#ffffff';
    ctx.fillText((r + 1) + '. ' + k.name + (k.done ? '  ' + fmtTime(k.finishTime) : '  lap ' + clamp(k.lap, 1, LAPS)), x + 16, y);
  });
  ctx.fillStyle = '#22b573'; rr(BTN.again[0], BTN.again[1], BTN.again[2], BTN.again[3], 14); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = '900 23px system-ui, sans-serif';
  ctx.fillText('↻ RACE AGAIN (R)', 640, BTN.again[1] + 36);
  ctx.restore();
}

// ---------- staged screenshot states (real game code, posed moment) ----------
function stageShot() {
  if (!SHOT) return;
  if (SHOT === 'cover') { G.mode = 'count'; G.count = 2.4; return; }
  // run the real simulation headlessly with autopilot to reach a lively moment
  G.mode = 'race'; G.count = 0;
  const target = SHOT === 'race' ? 12 : SHOT === 'final' ? 34 : 400;
  let guard = 0;
  while (G.time < target && G.mode === 'race' && guard++ < 60 * 500) update(1 / 60);
  if (SHOT === 'race') {
    const p = G.karts[0]; p.item = 'boost'; p.boost = Math.max(p.boost, 1.4); p.speed = Math.max(p.speed, 315);
    banner('ROCKET BOOST!', 2);
  }
  if (SHOT === 'final') banner('FINAL LAP!', 2.4);
  if (SHOT === 'podium' && G.mode !== 'podium') { G.karts[0].prog = LAPS * N; finishRace(); }
  G.parts = G.parts.slice(-160);
}

// ---------- main loop ----------
reset();
stageShot();
let last = performance.now(), frozen = !!SHOT;
function frame(nowMs) {
  const now = nowMs / 1000;
  let dt = Math.min(0.05, (nowMs - last) / 1000); last = nowMs;
  if (!frozen) { // fixed-ish substeps keep physics stable
    const steps = Math.max(1, Math.round(dt / (1 / 120)));
    for (let s = 0; s < steps; s++) update(dt / steps);
  }
  ctx.save();
  if (G.shake > 0) ctx.translate((rnd() - 0.5) * G.shake * 22, (rnd() - 0.5) * G.shake * 22);
  drawScenery();
  drawTrack();
  drawBoxesAndSlicks(frozen ? 1.2 : now);
  for (const p of G.parts) {
    ctx.save(); ctx.globalAlpha = clamp(p.t * 1.8, 0, 0.9); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill(); ctx.restore();
  }
  const sorted = [...G.karts].sort((a, b) => a.y - b.y);
  for (const k of sorted) drawKart(k, frozen ? 1.2 : now);
  ctx.restore();
  drawHUD(frozen ? 1.2 : now);
  if (G.mode === 'podium') drawPodium(frozen ? 1.2 : now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.SUNSPILL = { state: G, reset, positionOf, fmtTime };
