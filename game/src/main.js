// main.js — Ember Ridge Grand Prix: menu, race, results.
// States: menu → countdown → racing → finished (plus pause). The loop runs
// at 60 Hz fixed steps. Photo mode (`?race=1&track=…&ff=…&autodrive=1`) skips
// the menu and fast-forwards a real race so screenshots show real gameplay.

import { TRACKS, buildTrack, gridPose } from './track.js';
import { DT, makeCar, stepCar, rankCars, kmh } from './physics.js';
import { RIVALS, PLAYER_CARS, aiDrive } from './ai.js';
import { makeRenderer } from './render.js';
import { makeAudio } from './audio.js';

const canvas = document.getElementById('game');
const renderer = makeRenderer(canvas);
const audio = makeAudio();

const hud = document.getElementById('hud');
const banner = document.getElementById('banner');
const menuEl = document.getElementById('menu');
const resultsEl = document.getElementById('results');
const pauseEl = document.getElementById('pause');

const params = new URLSearchParams(location.search);
const PHOTO = params.has('race') || params.has('ff') || params.has('autodrive');

// ---- selection state -------------------------------------------------------
let trackIndex = 0;
let carIndex = 0;
let track = buildTrack(TRACKS[0]);
let cars = [];
let player = null;
let state = 'menu'; // menu | countdown | racing | finished | paused
let stateBeforePause = 'racing';
let raceTime = 0;
let countdownT = 0;
let countdownStep = -1;
let skids = [];
let particles = [];
let cam = { x: 0, y: 0 };
let finishOrder = [];
let lastTick = 0;
let accumulator = 0;

const keys = {};
let mouse = { x: 0, y: 0, down: false };

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  audio.unlock();
  if (e.key.toLowerCase() === 'p' && (state === 'racing' || state === 'paused')) togglePause();
  if (e.key.toLowerCase() === 'r' && (state === 'racing' || state === 'finished' || state === 'paused')) startRace();
  if (e.key.toLowerCase() === 'm') toggleSound();
  if (e.key === 'Enter' && state === 'menu') startRace();
  if (e.key === 'Enter' && state === 'finished') startRace();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = e.clientX - r.left;
  mouse.y = e.clientY - r.top;
});

// ---- menu ------------------------------------------------------------------
function buildMenu() {
  const trackRow = document.getElementById('track-row');
  const carRow = document.getElementById('car-row');
  trackRow.innerHTML = '';
  carRow.innerHTML = '';
  TRACKS.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'pick' + (i === trackIndex ? ' selected' : '');
    const mini = document.createElement('canvas');
    mini.width = 186;
    mini.height = 74;
    drawTrackPreview(mini, t);
    const h = document.createElement('h3');
    h.textContent = t.name;
    const p = document.createElement('p');
    p.textContent = t.blurb;
    b.append(mini, h, p);
    b.addEventListener('click', () => { trackIndex = i; track = buildTrack(TRACKS[i]); buildMenu(); });
    trackRow.appendChild(b);
  });
  PLAYER_CARS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'pick' + (i === carIndex ? ' selected' : '');
    const h = document.createElement('h3');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = c.color;
    h.append(sw, document.createTextNode(c.name));
    const p = document.createElement('p');
    p.textContent = c.blurb;
    const s = document.createElement('div');
    s.className = 'stats';
    s.textContent = `TOP ${Math.round(c.topSpeed * 0.36)} km/h · ACCEL ${Math.round(c.accel / 3.4)} · GRIP ${c.grip.toFixed(1)}`;
    b.append(h, p, s);
    b.addEventListener('click', () => { carIndex = i; buildMenu(); });
    carRow.appendChild(b);
  });
}

function drawTrackPreview(mini, def) {
  const c = mini.getContext('2d');
  const t = buildTrack(def);
  const bw = t.bounds.maxX - t.bounds.minX;
  const bh = t.bounds.maxY - t.bounds.minY;
  const scale = Math.min(mini.width / bw, mini.height / bh) * 0.92;
  const ox = (mini.width - bw * scale) / 2 - t.bounds.minX * scale;
  const oy = (mini.height - bh * scale) / 2 - t.bounds.minY * scale;
  c.strokeStyle = '#3a3b40';
  c.lineWidth = 9;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(t.line[0][0] * scale + ox, t.line[0][1] * scale + oy);
  for (let i = 1; i <= t.count; i++) {
    c.lineTo(t.line[i % t.count][0] * scale + ox, t.line[i % t.count][1] * scale + oy);
  }
  c.closePath();
  c.stroke();
  c.strokeStyle = '#ffb340';
  c.lineWidth = 2;
  c.stroke();
  // Start line.
  c.fillStyle = '#fff';
  c.fillRect(t.line[0][0] * scale + ox - 4, t.line[0][1] * scale + oy - 4, 8, 8);
}

document.getElementById('start-btn').addEventListener('click', () => { audio.unlock(); startRace(); });
document.getElementById('again-btn').addEventListener('click', () => startRace());
document.getElementById('menu-btn').addEventListener('click', () => showMenu());
document.getElementById('sound-btn').addEventListener('click', () => toggleSound());

function toggleSound() {
  const muted = audio.toggleMute();
  document.getElementById('sound-btn').textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
}

// ---- race setup ------------------------------------------------------------
function startRace() {
  track = buildTrack(TRACKS[trackIndex]);
  renderer.buildDecor(track);
  cars = [];
  const defs = [PLAYER_CARS[carIndex], ...RIVALS];
  defs.forEach((def, i) => {
    cars.push(makeCar(def, gridPose(track, i)));
  });
  player = cars[0];
  skids = [];
  particles = [];
  raceTime = 0;
  countdownT = 0;
  countdownStep = -1;
  finishOrder = [];
  for (const c of cars) {
    c.lapStart = 0;
    c.nextSector = 1;
  }
  cam.x = player.x - 640;
  cam.y = player.y - 400;
  menuEl.classList.add('hidden');
  resultsEl.classList.add('hidden');
  pauseEl.classList.add('hidden');
  hud.classList.remove('hidden');
  document.getElementById('hud-track').textContent = track.name;
  state = 'countdown';
  showCountdown(0);
}

function showMenu() {
  state = 'menu';
  menuEl.classList.remove('hidden');
  resultsEl.classList.add('hidden');
  hud.classList.add('hidden');
  banner.classList.add('hidden');
  buildMenu();
  // Attract mode: an AI field races behind the menu.
  startDemoRace();
}

function startDemoRace() {
  track = buildTrack(TRACKS[trackIndex]);
  renderer.buildDecor(track);
  cars = [];
  const defs = [PLAYER_CARS[carIndex], ...RIVALS];
  defs.forEach((def, i) => cars.push(makeCar(def, gridPose(track, i))));
  player = cars[0];
  skids = [];
  particles = [];
  raceTime = 0;
  cam.x = player.x - 640;
  cam.y = player.y - 400;
}

function togglePause() {
  if (state === 'paused') {
    state = stateBeforePause;
    pauseEl.classList.add('hidden');
  } else {
    stateBeforePause = state;
    state = 'paused';
    pauseEl.classList.remove('hidden');
  }
}

// ---- countdown -------------------------------------------------------------
function showCountdown(step) {
  countdownStep = step;
  if (step < 3) {
    banner.classList.remove('hidden');
    banner.innerHTML = `<div class="lights">${[0, 1, 2].map((i) => `<div class="light${i <= step ? ' on' : ''}"></div>`).join('')}</div><div class="sub">GET READY</div>`;
    audio.countBeep(false);
  } else {
    banner.innerHTML = `<div class="big" style="color:#37d148">GO!</div>`;
    audio.countBeep(true);
    setTimeout(() => { if (state === 'racing') banner.classList.add('hidden'); }, 700);
  }
}

// ---- per-tick simulation ----------------------------------------------------
function playerInput() {
  const up = keys['w'] || keys['arrowup'];
  const down = keys['s'] || keys['arrowdown'];
  const left = keys['a'] || keys['arrowleft'];
  const right = keys['d'] || keys['arrowright'];
  return {
    throttle: up ? 1 : 0,
    brake: down ? 1 : 0,
    steer: (left ? -1 : 0) + (right ? 1 : 0),
    drift: !!keys[' '],
  };
}

function addSkid(car, prevX, prevY) {
  const bx = car.x - Math.cos(car.angle) * 14;
  const by = car.y - Math.sin(car.angle) * 14;
  const px = Math.cos(car.angle + Math.PI / 2);
  const py = Math.sin(car.angle + Math.PI / 2);
  for (const side of [-9, 9]) {
    skids.push({
      x1: bx + px * side, y1: by + py * side,
      x2: bx + px * side - car.vx * DT, y2: by + py * side - car.vy * DT,
      life: 1,
    });
  }
  if (skids.length > 500) skids.splice(0, skids.length - 500);
}

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.4 + Math.random() * 0.6);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, size: 2 + Math.random() * 3, color });
  }
}

function tick(dt) {
  if (state === 'countdown') {
    countdownT += dt;
    const step = Math.min(3, Math.floor(countdownT / 0.8));
    if (step !== countdownStep) showCountdown(step);
    if (countdownT >= 2.4) {
      state = 'racing';
      raceTime = 0;
      for (const c of cars) c.lapStart = 0;
    }
    return;
  }
  if (state !== 'racing' && state !== 'menu') return;
  raceTime += dt;
  const autodrive = PHOTO && params.get('autodrive') === '1';
  for (const car of cars) {
    if (car.finished) continue;
    const isPlayer = car === player;
    const prevX = car.x;
    const prevY = car.y;
    const input = (isPlayer && !autodrive && state === 'racing')
      ? playerInput()
      : aiDrive(car, car === player ? PLAYER_CARS[carIndex] : RIVALS[cars.indexOf(car) - 1], track, raceTime);
    const events = stepCar(car, input, track, dt);
    if (car.drift) addSkid(car, prevX, prevY);
    if (car.scraping) {
      burst(car.x, car.y, '#ffb340', 2, 90);
      if (isPlayer) audio.scrape();
    }
    for (const ev of events) {
      if (ev === 'lap') onLap(car);
      if (ev === 'drift' && isPlayer) burst(car.x, car.y, '#ffffff', 1, 40);
    }
    if (state === 'racing' && !car.finished && car.lap > track.laps) {
      car.finished = true;
      car.finishTime = raceTime;
      finishOrder.push(car);
      burst(car.x, car.y, '#ffd94d', 26, 160);
      if (car === player) {
        audio.finishFanfare();
        showBanner(`FINISH — ${ordinal(finishOrder.length)} PLACE`, `Total ${fmtTime(raceTime)} · Best lap ${fmtTime(car.bestLap)}`);
      } else if (state === 'racing') {
        showBanner(`${car.name} finishes ${ordinal(finishOrder.length)}`, '');
      }
      if (finishOrder.length === cars.length) endRace();
    }
  }
  // Car-to-car contact: soft circles, so rivals cannot drive through the
  // player and the field cannot stack into one pile on the racing line.
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 42;
      if (d > 0.01 && d < min) {
        const nx = dx / d;
        const ny = dy / d;
        const push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        // Exchange a little speed along the contact normal.
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const imp = -rel * 0.4;
          a.vx -= nx * imp; a.vy -= ny * imp;
          b.vx += nx * imp; b.vy += ny * imp;
          if (a === player || b === player) burst((a.x + b.x) / 2, (a.y + b.y) / 2, '#ffd94d', 3, 60);
        }
      }
    }
  }
  // Particles and skid fade.
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
    p.life -= dt * 1.6;
  }
  particles = particles.filter((p) => p.life > 0);
  for (const s of skids) s.life -= dt * 0.08;
  skids = skids.filter((s) => s.life > 0.05);
  // Camera: smooth follow on the player, clamped to the track bounds.
  const tx = player.x - 640;
  const ty = player.y - 400;
  cam.x += (tx - cam.x) * Math.min(1, dt * 5);
  cam.y += (ty - cam.y) * Math.min(1, dt * 5);
  // Attract mode: when the demo field finishes, line them up again.
  if (state === 'menu' && cars.length > 0 && cars.every((c) => c.finished)) {
    startDemoRace();
  }
  // Engine + skid audio from the player's car.
  audio.engine(Math.min(1, Math.abs(player.speed) / player.topSpeed), player.drift, state === 'racing');
}

function onLap(car) {
  const lapTime = raceTime - car.lapStart;
  car.lapStart = raceTime;
  if (car.lap > 1 && lapTime > 5) {
    car.lapTimes.push(lapTime);
    if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
  }
  if (car === player) {
    audio.lapChime();
    if (state === 'racing' && car.lap <= track.laps) {
      showBanner(car.lap > track.laps ? 'FINAL LAP — GO!' : `LAP ${car.lap}`, car.bestLap ? `Last lap ${fmtTime(lapTime)}` : '');
      setTimeout(() => { if (state === 'racing') banner.classList.add('hidden'); }, 1600);
    }
  }
}

function endRace() {
  state = 'finished';
  const order = rankCars(cars);
  document.getElementById('results-title').textContent =
    player.finished && order[0] === player ? '🏆 YOU WIN!' : 'RACE COMPLETE';
  const table = document.getElementById('results-table');
  table.innerHTML = '';
  order.forEach((car, i) => {
    const row = document.createElement('div');
    row.className = 'res-row' + (car === player ? ' me' : '');
    const gap = i === 0 ? '' : `+${fmtTime(car.finishTime - order[0].finishTime)}`;
    row.innerHTML = `<span class="rpos">${ordinal(i + 1)}</span><span class="rname">${car.name} · #${car.number}</span><span>${fmtTime(car.finishTime)}</span><span style="width:90px;text-align:right">${gap}</span><span style="width:110px;text-align:right">Best ${car.bestLap ? fmtTime(car.bestLap) : '--'}</span>`;
    table.appendChild(row);
  });
  resultsEl.classList.remove('hidden');
  banner.classList.add('hidden');
}

function showBanner(big, sub) {
  banner.classList.remove('hidden');
  banner.innerHTML = `<div class="big" style="font-size:44px">${big}</div>${sub ? `<div class="sub">${sub}</div>` : ''}`;
}

// ---- HUD -------------------------------------------------------------------
function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

function fmtTime(t) {
  if (!t || !isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function updateHud() {
  if (state === 'menu') return;
  const order = rankCars(cars);
  const pos = order.indexOf(player) + 1;
  const lapEl = document.getElementById('hud-lap');
  lapEl.textContent = `${Math.min(player.lap, track.laps)}/${track.laps}`;
  lapEl.classList.toggle('hot', player.lap === track.laps);
  const posEl = document.getElementById('hud-pos');
  posEl.textContent = ordinal(pos);
  posEl.classList.toggle('p1', pos === 1);
  document.getElementById('hud-time').textContent = fmtTime(raceTime);
  document.getElementById('hud-best').textContent = fmtTime(player.bestLap);
  document.getElementById('hud-speed').textContent = String(kmh(player));
  document.getElementById('hud-gear').textContent =
    player.wrongWay ? '⚠ WRONG WAY' : player.offTrack ? 'OFF TRACK — SLOW' : player.drift ? 'DRIFTING!' : 'DRIFT: SPACE';
}

// ---- main loop ---------------------------------------------------------------
function frame(now) {
  requestAnimationFrame(frame);
  if (!lastTick) lastTick = now;
  let dt = (now - lastTick) / 1000;
  lastTick = now;
  if (dt > 0.1) dt = 0.1;
  if (state !== 'paused') {
    accumulator += dt;
    let steps = 0;
    while (accumulator >= DT && steps < 5) {
      tick(DT);
      accumulator -= DT;
      steps++;
    }
    if (steps === 5) accumulator = 0;
  }
  renderer.render({ track, cars, player, skids, particles, cam, showMinimap: state !== 'menu' });
  updateHud();
}

// ---- photo mode: skip the menu, fast-forward a real race --------------------
function applyPhotoMode() {
  const t = params.get('track');
  if (t) {
    const i = TRACKS.findIndex((x) => x.id === t);
    if (i >= 0) trackIndex = i;
  }
  const c = params.get('car');
  if (c) {
    const i = PLAYER_CARS.findIndex((x) => x.name.toLowerCase().includes(c.toLowerCase()));
    if (i >= 0) carIndex = i;
  }
  startRace();
  state = 'racing'; // skip the countdown lights for a clean action shot
  banner.classList.add('hidden');
  const ff = parseInt(params.get('ff') || '0', 10);
  for (let i = 0; i < ff; i++) tick(DT);
  raceTime = ff * DT;
}

// Debug handle for automated play-testing (no secrets, race state only).
window.__game = {
  get state() { return state; },
  get player() {
    if (!player) return null;
    return {
      lap: player.lap, laps: track.laps, speedKmh: kmh(player),
      position: rankCars(cars).indexOf(player) + 1,
      raceTime, finished: player.finished, offTrack: player.offTrack,
      x: Math.round(player.x), y: Math.round(player.y),
    };
  },
  get cars() { return cars.map((c) => ({ name: c.name, lap: c.lap, finished: c.finished, dist: Math.round(c.raceDistance) })); },
};

// ---- boot --------------------------------------------------------------------
buildMenu();
if (PHOTO) {
  applyPhotoMode();
} else {
  showMenu();
}
requestAnimationFrame(frame);
