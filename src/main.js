import './style.css';
import * as THREE from 'three';
import { createPBRTextures } from './textures.js';
import { ZONES, TOTAL_LENGTH, FINISH_S, sampleTrack, obstacles, ramps, hasCrashPad } from './track.js';
import { THEMES, buildWorldScene } from './world.js';
import { createBikeRig } from './bikeRig.js';
import { createPostFX } from './postfx.js';
import { createParticles } from './particles.js';
import { createAudioEngine } from './audio.js';

// =========================================================================
// RENDERER SETUP (WebGL2 + PCFSoftShadowMap + ACES)
// =========================================================================
const canvas = document.getElementById('gl-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const maxAniso = renderer.capabilities.getMaxAnisotropy();
const dpr = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight, false);

// Build Procedural PBR Texture Library, World, Hero Bike Rig, PostFX, Particles, Audio
const textures = createPBRTextures(maxAniso);
const THEME_ORDER = ['day', 'sunset', 'overcast'];
let themeIdx = 0;
let ultraFX = true;

const world = buildWorldScene(renderer, textures, THEME_ORDER[themeIdx]);
const worldCam = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.14, 560);
const bikeRig = createBikeRig(textures, world.initialEnv);
const postFX = createPostFX(renderer, canvas.width, canvas.height);
const particles = createParticles(world.scene, 260);
const audio = createAudioEngine();

// =========================================================================
// RACE STATE, RIVALS & LEADERBOARD
// =========================================================================
const RIVALS = [
  { name: 'Marco R.', time: 61.80 },
  { name: 'Luca V.',  time: 66.40 },
  { name: 'Elena B.', time: 71.25 },
  { name: 'Bilal K.', time: 77.90 },
  { name: 'Alex M.',  time: 85.40 }
];
const SECTOR_PAR = [0, 1.0, 11.2, 25.4, 36.2, 50.8];

let personalBest = null;
try {
  const saved = localStorage.getItem('genova_aaa_pb');
  if (saved) personalBest = parseFloat(saved);
} catch (e) {}

const state = {
  mode: 'ready', // 'ready' | 'racing' | 'wipeout' | 'finished'
  s: 5.5,
  d: 0.0,
  h: 0.0,
  speed: 0.0,
  latVel: 0.0,
  vertVel: 0.0,
  steer: 0.0,
  bank: 0.0,
  wheelRot: 0.0,
  pedalPhase: 0.0,
  forkComp: 0.0,
  shake: 0.0,
  damage: 0.0,
  desat: 0.0,
  time: 0.0,
  topSpeedKmh: 0,
  zoneId: 0,
  wipeoutRoll: 0.0,
  wipeoutDrop: 0.0
};

const keys = { left: false, right: false, up: false, down: false, jump: false };

// DOM References
const elTime = document.getElementById('hud-time');
const elZone = document.getElementById('hud-zone');
const elZoneShort = document.getElementById('hud-zone-short');
const elSpeed = document.getElementById('hud-speed');
const elSpeedBar = document.getElementById('hud-speed-bar');
const elDist = document.getElementById('hud-dist');
const elProg = document.getElementById('hud-prog');
const elPB = document.getElementById('hud-pb');
const elSplit = document.getElementById('split-badge');
const elLaunchBar = document.getElementById('launch-bar');
const elModal = document.getElementById('overlay-modal');
const elResCard = document.getElementById('result-card');
const elResTag = document.getElementById('result-tag');
const elResHead = document.getElementById('result-heading');
const elResSub = document.getElementById('result-sub');
const elStatTime = document.getElementById('stat-time');
const elStatSpeed = document.getElementById('stat-speed');
const elStatDist = document.getElementById('stat-dist');
const elLbList = document.getElementById('lb-list');
const elCallout = document.getElementById('callout');
const elCalloutTitle = document.getElementById('callout-title');
const elCalloutSub = document.getElementById('callout-sub');
const btnTheme = document.getElementById('btn-theme');
const btnQuality = document.getElementById('btn-quality');
const btnSfx = document.getElementById('btn-sfx');
const btnMusic = document.getElementById('btn-music');
const elTouch = document.getElementById('touch-controls');

let calloutTimer = 0;
let splitTimer = 0;

function fmtTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec * 100) % 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function showCallout(title, sub, dur = 1.9) {
  elCalloutTitle.textContent = title;
  elCalloutSub.textContent = sub;
  elCallout.classList.add('show');
  calloutTimer = dur;
}

function showSplit(deltaSec) {
  const sign = deltaSec <= 0 ? '-' : '+';
  elSplit.textContent = `SPLIT ${sign}${Math.abs(deltaSec).toFixed(2)}s`;
  elSplit.className = deltaSec <= 0 ? 'show ahead' : 'show behind';
  splitTimer = 2.4;
}

function renderPB() {
  elPB.textContent = fmtTime(personalBest);
}
renderPB();

function renderLeaderboard(finishedTime = null) {
  const list = RIVALS.map((r) => ({ ...r, you: false }));
  if (finishedTime != null) list.push({ name: 'YOU (RUN)', time: finishedTime, you: true });
  else if (personalBest != null) list.push({ name: 'YOU (BEST)', time: personalBest, you: true });
  list.sort((a, b) => a.time - b.time);

  elLbList.innerHTML = list.map((e, i) => `
    <li class="lb-item ${e.you ? 'you' : ''}">
      <span><span class="lb-rank">#${i + 1}</span>${e.name}</span>
      <span>${fmtTime(e.time)}</span>
    </li>
  `).join('');
}

function resetRun(autoStart = false) {
  state.mode = autoStart ? 'racing' : 'ready';
  state.s = 5.5;
  state.d = 0.0;
  state.h = 0.0;
  state.speed = autoStart ? 7.8 : 0.0;
  state.latVel = 0.0;
  state.vertVel = 0.0;
  state.steer = 0.0;
  state.bank = 0.0;
  state.forkComp = 0.0;
  state.shake = 0.0;
  state.damage = 0.0;
  state.desat = 0.0;
  state.time = 0.0;
  state.topSpeedKmh = 0;
  state.zoneId = 0;
  state.wipeoutRoll = 0.0;
  state.wipeoutDrop = 0.0;

  for (const ob of obstacles) ob.hit = false;
  for (const r of ramps) r.launched = false;

  elModal.classList.remove('visible');
  elLaunchBar.style.display = autoStart ? 'none' : 'flex';
  elZone.textContent = ZONES[0].name;
  elZoneShort.textContent = ZONES[0].short;
  if (autoStart) {
    audio.init();
    showCallout('DROP IN!', 'PORTO 27 DESCENT', 1.3);
  }
}

function startRace() {
  if (state.mode !== 'ready') return;
  audio.init();
  state.mode = 'racing';
  state.speed = Math.max(state.speed, 7.2);
  elLaunchBar.style.display = 'none';
  showCallout('DROP IN!', 'PORTO 27 DESCENT', 1.3);
}

function triggerWipeout(reason) {
  if (state.mode !== 'racing') return;
  state.mode = 'wipeout';
  state.damage = 0.92;
  state.shake = 0.55;
  audio.playImpact('wipeout');

  const pt = sampleTrack(state.s);
  particles.burstSparks(pt.x + pt.rx * state.d, pt.y + 0.4, pt.z + pt.rz * state.d, 22);

  elResCard.classList.remove('win');
  elResTag.textContent = 'RACE STOPPED';
  elResHead.textContent = 'WIPEOUT';
  elResSub.textContent = `${reason} at ${Math.round(state.speed * 3.6)} km/h — ${ZONES[state.zoneId].name}`;
  elStatTime.textContent = fmtTime(state.time);
  elStatSpeed.textContent = `${state.topSpeedKmh} km/h`;
  elStatDist.textContent = `${Math.round((state.s / TOTAL_LENGTH) * 100)}%`;
  renderLeaderboard(null);

  setTimeout(() => {
    if (state.mode === 'wipeout') elModal.classList.add('visible');
  }, 540);
}

function triggerFinish() {
  if (state.mode !== 'racing') return;
  state.mode = 'finished';
  audio.playWin();

  const finPt = sampleTrack(FINISH_S);
  particles.burstConfetti(finPt.x, finPt.y, finPt.z, 90);

  let isPB = false;
  if (personalBest == null || state.time < personalBest) {
    personalBest = state.time;
    isPB = true;
    try { localStorage.setItem('genova_aaa_pb', String(personalBest)); } catch (e) {}
    renderPB();
  }

  elResCard.classList.add('win');
  elResTag.textContent = isPB ? 'NEW COURSE RECORD!' : 'STAGE COMPLETE';
  elResHead.textContent = 'FINISHED!';
  elResSub.textContent = `Porto 27 Crossed — Official Time ${fmtTime(state.time)}`;
  elStatTime.textContent = fmtTime(state.time);
  elStatSpeed.textContent = `${state.topSpeedKmh} km/h`;
  elStatDist.textContent = '100%';
  renderLeaderboard(state.time);
  elModal.classList.add('visible');
}

function cycleTheme() {
  themeIdx = (themeIdx + 1) % THEME_ORDER.length;
  const key = THEME_ORDER[themeIdx];
  const envTex = world.applyTheme(key);
  bikeRig.syncTheme(THEMES[key], envTex);
  btnTheme.textContent = THEMES[key].label;
}

// Programmatic QA warp helper (no keyboard binding) for thorough multi-zone verification
window.__QA_WARP = (sMeters) => {
  audio.init();
  const s = Math.max(0, Math.min(FINISH_S - 4, Number(sMeters) || 0));
  state.mode = 'racing';
  state.s = s;
  state.d = 0;
  state.h = 0;
  state.speed = 15.5;
  state.latVel = 0;
  state.vertVel = 0;
  state.wipeoutRoll = 0;
  state.wipeoutDrop = 0;
  state.desat = 0;
  state.damage = 0;
  elModal.classList.remove('visible');
  elLaunchBar.style.display = 'none';
  const pt = sampleTrack(s);
  state.zoneId = pt.zoneId;
  elZone.textContent = ZONES[pt.zoneId].name;
  elZoneShort.textContent = ZONES[pt.zoneId].short;
  return { s: state.s, zone: ZONES[pt.zoneId].name };
};

// Event Listeners
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = true;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') {
    keys.up = true;
    if (state.mode === 'ready') startRace();
  }
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = true;
  if (e.code === 'Space') {
    keys.jump = true;
    if (state.mode === 'ready') startRace();
  }
  if (e.code === 'KeyR') resetRun(true);
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = false;
  if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = false;
  if (e.code === 'Space') keys.jump = false;
});

document.getElementById('btn-launch').addEventListener('click', startRace);
document.getElementById('btn-retry-top').addEventListener('click', () => resetRun(true));
document.getElementById('btn-modal-retry').addEventListener('click', () => resetRun(true));
document.getElementById('btn-modal-theme').addEventListener('click', cycleTheme);
btnTheme.addEventListener('click', cycleTheme);
btnQuality.addEventListener('click', () => {
  ultraFX = !ultraFX;
  btnQuality.textContent = ultraFX ? 'Ultra FX' : 'High FX';
});
btnSfx.addEventListener('click', () => {
  const on = audio.toggleSfx();
  btnSfx.textContent = on ? '🔊 SFX' : '🔇 Muted';
});
btnMusic.addEventListener('click', () => {
  const on = audio.toggleMusic();
  btnMusic.textContent = on ? '🎵 Beat' : '🎵 Off';
});

if (('ontouchstart' in window) || navigator.maxTouchPoints > 0) elTouch.classList.add('active');
document.getElementById('btn-pad').addEventListener('click', () => elTouch.classList.toggle('active'));

function bindTouch(id, key, autoStart = false) {
  const el = document.getElementById(id);
  const down = (ev) => {
    ev.preventDefault();
    keys[key] = true;
    el.classList.add('pressed');
    if (autoStart && state.mode === 'ready') startRace();
  };
  const up = (ev) => {
    ev.preventDefault();
    keys[key] = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('touchstart', down, { passive: false });
  el.addEventListener('touchend', up, { passive: false });
  el.addEventListener('touchcancel', up, { passive: false });
  el.addEventListener('mousedown', down);
  window.addEventListener('mouseup', () => { keys[key] = false; el.classList.remove('pressed'); });
}
bindTouch('t-left', 'left');
bindTouch('t-right', 'right');
bindTouch('t-pedal', 'up', true);
bindTouch('t-brake', 'down');
bindTouch('t-jump', 'jump', true);

function handleResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const newDpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(newDpr);
  renderer.setSize(w, h, false);
  worldCam.aspect = w / Math.max(1, h);
  worldCam.updateProjectionMatrix();
  bikeRig.resize(w, h);
  postFX.setSize(canvas.width, canvas.height);
}
window.addEventListener('resize', handleResize);

// =========================================================================
// PHYSICS STEP
// =========================================================================
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function stepPhysics(dt) {
  if (calloutTimer > 0) {
    calloutTimer -= dt;
    if (calloutTimer <= 0) elCallout.classList.remove('show');
  }
  if (splitTimer > 0) {
    splitTimer -= dt;
    if (splitTimer <= 0) elSplit.className = '';
  }

  state.damage = Math.max(0, state.damage - dt * 2.1);
  state.shake = Math.max(0, state.shake - dt * 2.4);
  state.forkComp = lerp(state.forkComp, 0, Math.min(1, dt * 11));

  if (state.mode === 'wipeout') {
    state.speed = Math.max(0, state.speed - 22 * dt);
    state.s = Math.min(FINISH_S - 2, state.s + state.speed * dt);
    state.wipeoutRoll = lerp(state.wipeoutRoll, 1.12, dt * 6.5);
    state.wipeoutDrop = lerp(state.wipeoutDrop, 0.85, dt * 6.5);
    state.desat = lerp(state.desat, 0.65, dt * 3.0);
    audio.update(dt, state, keys, false, false, false);
    return;
  }

  if (state.mode !== 'racing') {
    audio.update(dt, state, keys, false, false, false);
    return;
  }

  state.time += dt;
  const pt = sampleTrack(state.s);

  if (pt.zoneId !== state.zoneId) {
    state.zoneId = pt.zoneId;
    const z = ZONES[pt.zoneId];
    elZone.textContent = z.name;
    elZoneShort.textContent = z.short;
    showCallout(z.name, z.sub, 1.85);
    if (pt.zoneId >= 2) showSplit(state.time - SECTOR_PAR[pt.zoneId]);
  }

  // Slope gravity + pedal boost - brake - aerodynamic drag
  const grav = pt.slope * 36.5;
  const pedal = keys.up ? 10.6 : 0;
  const brake = keys.down ? 24.0 : 0;
  const drag = 0.0112 * state.speed * state.speed + 0.14 * state.speed;

  state.speed = clamp(state.speed + (grav + pedal - brake - drag) * dt, 4.4, 24.5);
  const kmh = Math.round(state.speed * 3.6);
  if (kmh > state.topSpeedKmh) state.topSpeedKmh = kmh;

  // Steering + grip + centrifugal bend pull
  const steerIn = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  state.steer = lerp(state.steer, steerIn, Math.min(1, dt * 11));
  const grip = state.h > 0.08 ? 0.36 : (keys.down ? 1.24 : 1.0);
  const targetLat = state.steer * (5.8 + state.speed * 0.2) * grip;
  const centrifugal = -pt.curv * state.speed * state.speed * 0.32;
  state.latVel = lerp(state.latVel, targetLat + centrifugal, Math.min(1, dt * 9.5));

  state.s += state.speed * dt;
  state.d += state.latVel * dt;

  // Jump ramps
  let groundH = 0;
  for (const r of ramps) {
    if (state.s >= r.s && state.s <= r.s + r.len && Math.abs(state.d - r.d) <= r.width * 0.56) {
      const p = (state.s - r.s) / r.len;
      groundH = Math.max(groundH, p * r.height);
      if (p > 0.85 && !r.launched && state.h <= groundH + 0.2) {
        r.launched = true;
        state.vertVel = 5.6 + state.speed * 0.18;
        state.speed = Math.min(25.0, state.speed + 2.4);
        audio.playJump();
        showCallout('BIG AIR!', 'SPEED BOOST', 1.2);
      }
    }
  }

  const grounded = state.h <= groundH + 0.04;
  if (keys.jump && grounded && state.vertVel <= 0.1) {
    state.vertVel = 4.7;
    audio.playJump();
  }

  if (!grounded || state.vertVel > 0) {
    state.vertVel -= 15.8 * dt;
    state.h += state.vertVel * dt;
    if (state.h <= groundH) {
      state.h = groundH;
      const imp = Math.abs(state.vertVel);
      if (imp > 4.0) {
        state.forkComp = Math.min(0.18, imp * 0.022);
        state.shake = Math.max(state.shake, Math.min(0.18, imp * 0.016));
        audio.playImpact('graze');
        particles.burstDust(pt.x + pt.rx * state.d, pt.y + 0.15, pt.z + pt.rz * state.d, 14);
      }
      state.vertVel = 0;
    }
  } else {
    state.h = groundH;
    if (pt.isStairs) {
      state.shake = Math.max(state.shake, 0.072);
      state.forkComp = Math.max(state.forkComp, 0.065 * Math.abs(Math.sin(state.s * 3.8)));
    }
    if (keys.down && state.speed > 10 && Math.random() < 0.25) {
      particles.burstDust(pt.x + pt.rx * state.d, pt.y + 0.08, pt.z + pt.rz * state.d, 1);
    }
  }

  // Wall collision (crash pads cushion outer corners!)
  const margin = pt.halfW - 0.44;
  if (Math.abs(state.d) > margin) {
    const side = Math.sign(state.d);
    const latImp = Math.abs(state.latVel);
    const padded = hasCrashPad(state.s, side);
    state.d = side * margin;

    if (!padded && latImp > 6.2 && state.speed > 13.8) {
      triggerWipeout('Wall Slam');
      return;
    }

    state.latVel = -side * Math.max(padded ? 3.8 : 2.6, latImp * 0.5);
    state.speed *= padded ? 0.90 : 0.84;
    state.damage = padded ? 0.22 : 0.36;
    state.shake = Math.max(state.shake, padded ? 0.14 : 0.18);
    audio.playImpact(padded ? 'pad' : 'graze');
    if (!padded) particles.burstSparks(pt.x + pt.rx * state.d, pt.y + 0.5, pt.z + pt.rz * state.d, 10);
  }

  // Street bin obstacle collision
  for (const ob of obstacles) {
    if (ob.hit) continue;
    if (Math.abs(state.s - ob.s) < 0.72 && Math.abs(state.d - ob.d) < ob.radius + 0.36 && state.h < 0.96) {
      ob.hit = true;
      if (state.speed > 10.5) {
        triggerWipeout('Street Bin Crash');
        return;
      } else {
        state.speed *= 0.55;
        state.damage = 0.45;
        state.shake = 0.24;
        audio.playImpact('graze');
      }
    }
  }

  if (state.s >= FINISH_S) {
    triggerFinish();
    return;
  }

  state.bank = lerp(state.bank, -state.steer * 0.22 - pt.curv * state.speed * 0.012 + pt.bank * 0.5, Math.min(1, dt * 10));
  state.wheelRot += (state.speed / 0.30) * dt;
  if (keys.up && grounded) state.pedalPhase += dt * 11.5;

  audio.update(dt, state, keys, pt.isStairs, pt.zoneId === 2 || pt.zoneId === 5, pt.zoneId === 4);
}

// =========================================================================
// MAIN LOOP
// =========================================================================
const eyeVec = new THREE.Vector3();
const targetVec = new THREE.Vector3();
const upVec = new THREE.Vector3();

let lastNow = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  const elapsed = now * 0.001;

  stepPhysics(dt);
  particles.update(dt);
  world.updateWorld(elapsed);

  const pt = sampleTrack(state.s);
  const ptAhead = sampleTrack(state.s + 12.0);
  const speedNorm = clamp((state.speed - 11.0) / 13.5, 0, 1);

  // Dynamic GoPro FOV Warp
  worldCam.fov = 68 + clamp(state.speed / 24, 0, 1) * 18;
  worldCam.updateProjectionMatrix();

  const sx = (Math.random() - 0.5) * state.shake * 0.22;
  const sy = (Math.random() - 0.5) * state.shake * 0.20;
  const pedalBob = (keys.up && state.mode === 'racing') ? Math.sin(state.pedalPhase) * 0.025 : 0;

  eyeVec.set(
    pt.x + pt.rx * (state.d + sx),
    pt.y + 1.48 + state.h - state.wipeoutDrop - state.forkComp * 0.45 + pedalBob + sy,
    pt.z + pt.rz * (state.d + sx)
  );
  targetVec.set(
    ptAhead.x + ptAhead.rx * (state.d * 0.55 + state.steer * 1.1),
    ptAhead.y + 1.18 + state.h * 0.35 - state.wipeoutDrop * 0.85,
    ptAhead.z + ptAhead.rz * (state.d * 0.55 + state.steer * 1.1)
  );
  const roll = state.bank + state.wipeoutRoll;
  upVec.set(pt.rx * Math.sin(roll), Math.cos(roll), pt.rz * Math.sin(roll)).normalize();

  worldCam.position.copy(eyeVec);
  worldCam.up.copy(upVec);
  worldCam.lookAt(targetVec);

  world.updateSunFollow(eyeVec);
  bikeRig.update(state, keys, dt, pt.isStairs);

  postFX.render(world.scene, worldCam, bikeRig, {
    speedNorm: state.mode === 'racing' ? speedNorm : 0,
    exposure: THEMES[THEME_ORDER[themeIdx]].exposure,
    shake: state.shake,
    damage: state.damage,
    desat: state.desat,
    time: elapsed,
    ultra: ultraFX,
    showBike: state.mode !== 'wipeout' || state.wipeoutRoll < 0.72
  });

  // Update HUD readouts
  elTime.textContent = fmtTime(state.time);
  const kmh = Math.round(state.speed * 3.6);
  elSpeed.textContent = String(kmh);
  elSpeedBar.style.width = `${clamp((kmh / 90) * 100, 0, 100).toFixed(0)}%`;
  elDist.textContent = `${Math.min(TOTAL_LENGTH, Math.round(state.s))} / ${TOTAL_LENGTH} M`;
  elProg.style.width = `${clamp((state.s / TOTAL_LENGTH) * 100, 0, 100).toFixed(1)}%`;
}

resetRun(false);
renderLeaderboard(null);

// Optional URL query params for direct zone preview / QA (?warp=380&theme=sunset)
(() => {
  const qs = new URLSearchParams(window.location.search);
  const th = qs.get('theme');
  if (th && THEME_ORDER.includes(th)) {
    themeIdx = THEME_ORDER.indexOf(th);
    const envTex = world.applyTheme(th);
    bikeRig.syncTheme(THEMES[th], envTex);
    btnTheme.textContent = THEMES[th].label;
  }
  const wp = qs.get('warp');
  if (wp !== null && !isNaN(Number(wp))) {
    window.__QA_WARP(Number(wp));
  }
})();

requestAnimationFrame(animate);
