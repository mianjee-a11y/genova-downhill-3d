import './style.css';
import * as THREE from 'three';
import { createPBRTexturesAsync, markTexturesDirty } from './textures.js';
import { ZONES, START_S, RACE_DISTANCE, FINISH_S, sampleTrack, obstacles, ramps, hasCrashPad } from './track.js';
import { THEMES, buildWorldScene } from './world.js';
import { createBikeRig } from './bikeRig.js';
import { createPostFX } from './postfx.js';
import { createParticles } from './particles.js';
import { createAudioEngine } from './audio.js';

// =========================================================================
// CONSTANTS & SETTINGS
// =========================================================================
const THEME_ORDER = ['day', 'sunset', 'overcast'];
const TIER_ORDER = ['low', 'medium', 'high', 'ultra'];
const DIFF_ORDER = ['normal', 'hard'];
const SETTINGS_KEY = 'genova_dh_settings_v1';

const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.1;
const MAX_SUBSTEPS = 12;

const DIFFICULTIES = {
  normal: {
    label: 'NORMAL',
    maxSpeed: 24.5,
    gravMult: 1.0,
    pedalAccel: 10.6,
    centrifugalMult: 1.0,
    airCentrifugalMult: 0.22,
    airGrip: 0.56,
    jumpVel: 6.55,
    jumpBuffer: 0.14,
    coyote: 0.08,
    wallSlamLatImp: 5.2,
    wallSlamSpeed: 12.5,
    wallGrindMult: 1.0,
    binWipeoutSpeed: 9.0,
    boostDeltas: [0.9, 2.3, 3.5],
    pbKey: 'genova_aaa_pb',
    rivals: [
      { name: 'Marco R.', time: 61.80 },
      { name: 'Luca V.',  time: 66.40 },
      { name: 'Elena B.', time: 71.25 },
      { name: 'Bilal K.', time: 77.90 },
      { name: 'Alex M.',  time: 85.40 }
    ]
  },
  hard: {
    label: 'HARD',
    maxSpeed: 26.5,
    gravMult: 1.12,
    pedalAccel: 11.4,
    centrifugalMult: 1.15,
    airCentrifugalMult: 0.24,
    airGrip: 0.52,
    jumpVel: 6.45,
    jumpBuffer: 0.11,
    coyote: 0.06,
    wallSlamLatImp: 4.5,
    wallSlamSpeed: 11.4,
    wallGrindMult: 1.35,
    binWipeoutSpeed: 7.5,
    boostDeltas: [0.7, 1.5, 2.5],
    pbKey: 'genova_aaa_pb_hard',
    rivals: [
      { name: 'Marco R.', time: 57.50 },
      { name: 'Luca V.',  time: 61.80 },
      { name: 'Elena B.', time: 66.40 },
      { name: 'Bilal K.', time: 72.10 },
      { name: 'Alex M.',  time: 78.60 }
    ]
  }
};

// Jump physics baseline (Normal): midpoint peak = 6.55^2 / (2 * 17.6) = 1.219m (clears 0.96m bins)
const GRAVITY_UP = 17.6;
const GRAVITY_DOWN = 19.2;

const DEFAULT_SETTINGS = {
  difficulty: 'normal', // 'normal' | 'hard'
  preset: 'auto',       // 'auto' | 'low' | 'medium' | 'high' | 'ultra'
  shadows: null,        // null = follow preset, or 'off' | 'low' | 'medium' | 'high'
  motionBlur: null,     // null = follow preset, or boolean
  dynamicRes: true,
  theme: 'day',         // 'day' | 'sunset' | 'overcast'
  autoPedal: true,
  touchMode: 'auto',    // 'auto' | 'on' | 'off'
  touchBrake: false,
  sfx: true,
  music: false
};

const QUALITY_TIERS = {
  low: {
    maxDpr: 1.0, baseScale: 0.78, minScale: 0.55, maxScale: 0.85,
    shadows: 'off', samples: 0, bloom: false, motionBlur: false,
    effects: 0.0, far: 480, crowdStride: 3, particleMult: 0.35
  },
  medium: {
    maxDpr: 1.25, baseScale: 0.90, minScale: 0.65, maxScale: 1.0,
    shadows: 'low', samples: 0, bloom: false, motionBlur: false,
    effects: 0.45, far: 500, crowdStride: 2, particleMult: 0.65
  },
  high: {
    maxDpr: 1.5, baseScale: 1.0, minScale: 0.75, maxScale: 1.0,
    shadows: 'medium', samples: 2, bloom: true, motionBlur: true,
    effects: 1.0, far: 540, crowdStride: 1, particleMult: 1.0
  },
  ultra: {
    maxDpr: 2.0, baseScale: 1.0, minScale: 0.85, maxScale: 1.0,
    shadows: 'high', samples: 4, bloom: true, motionBlur: true,
    effects: 1.0, far: 560, crowdStride: 1, particleMult: 1.0
  }
};

const SECTOR_PAR = [0, 1.0, 11.2, 25.4, 36.2, 50.8];

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function loadSettings() {
  const merged = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (DIFF_ORDER.includes(parsed.difficulty)) merged.difficulty = parsed.difficulty;
        if (['auto', ...TIER_ORDER].includes(parsed.preset)) merged.preset = parsed.preset;
        if (parsed.shadows === null || ['off', 'low', 'medium', 'high'].includes(parsed.shadows)) merged.shadows = parsed.shadows;
        if (parsed.motionBlur === null || typeof parsed.motionBlur === 'boolean') merged.motionBlur = parsed.motionBlur;
        if (typeof parsed.dynamicRes === 'boolean') merged.dynamicRes = parsed.dynamicRes;
        if (THEME_ORDER.includes(parsed.theme)) merged.theme = parsed.theme;
        if (typeof parsed.autoPedal === 'boolean') merged.autoPedal = parsed.autoPedal;
        if (['auto', 'on', 'off'].includes(parsed.touchMode)) merged.touchMode = parsed.touchMode;
        if (typeof parsed.touchBrake === 'boolean') merged.touchBrake = parsed.touchBrake;
        if (typeof parsed.sfx === 'boolean') merged.sfx = parsed.sfx;
        if (typeof parsed.music === 'boolean') merged.music = parsed.music;
      }
    }
  } catch (e) {}
  return merged;
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {}
}

const settings = loadSettings();
const qs = new URLSearchParams(window.location.search);
const isTestParam = qs.has('test');
const initThemeParam = qs.get('theme');
if (initThemeParam && THEME_ORDER.includes(initThemeParam)) {
  settings.theme = initThemeParam;
}

function getDiff() {
  return DIFFICULTIES[settings.difficulty] || DIFFICULTIES.normal;
}

let personalBest = null;
function loadPB() {
  personalBest = null;
  try {
    const saved = localStorage.getItem(getDiff().pbKey);
    if (saved) {
      const parsed = parseFloat(saved);
      if (Number.isFinite(parsed) && parsed > 0) personalBest = parsed;
    }
  } catch (e) {}
}
loadPB();

// =========================================================================
// DOM REFERENCES
// =========================================================================
const canvas = document.getElementById('gl-canvas');
const elLoading = document.getElementById('loading-screen');
const elLoadingFill = document.getElementById('loading-bar-fill');
const elLoadingRole = document.getElementById('loading-progress-role');
const elLoadingPct = document.getElementById('loading-pct');
const elLoadingStatus = document.getElementById('loading-status');
const elWebglFallback = document.getElementById('webgl-fallback');
const elWebglReason = document.getElementById('webgl-error-reason');
const elContextLost = document.getElementById('context-lost-overlay');
const elHud = document.getElementById('hud');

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
const elLaunchKicker = document.getElementById('launch-kicker');
const elLaunchHead = document.getElementById('launch-head');

const elModal = document.getElementById('overlay-modal');
const elResCard = document.getElementById('result-card');
const elResTag = document.getElementById('result-tag');
const elResHead = document.getElementById('result-heading');
const elResSub = document.getElementById('result-sub');
const elStatTime = document.getElementById('stat-time');
const elStatSpeed = document.getElementById('stat-speed');
const elStatDist = document.getElementById('stat-dist');
const elLbNote = document.getElementById('lb-note');
const elLbList = document.getElementById('lb-list');

const elCallout = document.getElementById('callout');
const elCalloutTitle = document.getElementById('callout-title');
const elCalloutSub = document.getElementById('callout-sub');

const elTouch = document.getElementById('touch-controls');
const elTouchPedal = document.getElementById('t-pedal');
const elTouchBrake = document.getElementById('t-brake');

const btnPause = document.getElementById('btn-pause');
const btnSettings = document.getElementById('btn-settings');
const btnFullscreen = document.getElementById('btn-fullscreen');
const elFullscreenLbl = document.getElementById('btn-fullscreen-lbl');
const btnRetryTop = document.getElementById('btn-retry-top');

const dlgPause = document.getElementById('pause-dialog');
const elPauseReason = document.getElementById('pause-reason');
const btnPauseResume = document.getElementById('btn-pause-resume');
const btnPauseRestart = document.getElementById('btn-pause-restart');
const btnPauseSettings = document.getElementById('btn-pause-settings');
const btnPauseFullscreen = document.getElementById('btn-pause-fullscreen');

const dlgSettings = document.getElementById('settings-dialog');
const btnSettingsClose = document.getElementById('btn-settings-close');
const chkMotionBlur = document.getElementById('set-motion-blur');
const chkDynRes = document.getElementById('set-dyn-res');
const chkAutoPedal = document.getElementById('set-auto-pedal');
const chkTouchBrake = document.getElementById('set-touch-brake');
const chkSfx = document.getElementById('set-sfx');
const chkMusic = document.getElementById('set-music');
const elPerfReadout = document.getElementById('perf-readout');

// =========================================================================
// RUNTIME REFERENCES (initialized asynchronously)
// =========================================================================
let renderer = null;
let textures = null;
let world = null;
let worldCam = null;
let bikeRig = null;
let postFX = null;
let particles = null;
let audio = null;

let booted = false;
let contextLost = false;
let wasPausedByContext = false;
let pauseReturnReason = 'manual';
let virtualTimeMode = false;
let wipeoutModalTimer = null;

let effectivePreset = 'high';
let resScale = 1.0;
let appliedDpr = 1.0;
let avgFrameMs = 16.67;
let perfCheckTimer = 0;
let perfWarmup = 1.5;
let lowFpsStreak = 0;
let highFpsStreak = 0;
let simTime = 0;
let accumulator = 0;
let lastNow = performance.now();

let calloutTimer = 0;
let splitTimer = 0;
let lastContextCreationErr = '';

const state = {
  mode: 'ready', // 'ready' | 'racing' | 'wipeout' | 'finished'
  paused: false,
  pauseReason: '',
  s: START_S,
  d: 0.0,
  h: 0.0,
  groundH: 0.0,
  grounded: true,
  speed: 0.0,
  latVel: 0.0,
  vertVel: 0.0,
  steer: 0.0,
  bank: 0.0,
  wheelRot: 0.0,
  pedalPhase: 0.0,
  forkComp: 0.0,
  forkVel: 0.0,
  landingPitch: 0.0,
  shake: 0.0,
  damage: 0.0,
  desat: 0.0,
  time: 0.0,
  topSpeedKmh: 0,
  zoneId: 0,
  wipeoutRoll: 0.0,
  wipeoutDrop: 0.0,
  jumpBufferTimer: 0.0,
  coyoteTimer: 0.0,
  jumpedSinceGround: false,
  wallGrind: 0.0,
  wallSide: 0,
  wallHitCooldown: 0.0,
  boostTimer: 0.0,
  boostMaxSpeed: 24.5,
  startedFromGate: true,
  sectorsVisited: new Set([0]),
  riddenDistance: 0.0,
  isCompetitive: !isTestParam && !navigator.webdriver
};

const prevPose = {
  s: START_S,
  d: 0.0,
  h: 0.0,
  groundH: 0.0,
  bank: 0.0,
  steer: 0.0,
  forkComp: 0.0,
  landingPitch: 0.0,
  wheelRot: 0.0,
  wipeoutRoll: 0.0,
  wipeoutDrop: 0.0
};

function snapshotPose() {
  prevPose.s = state.s;
  prevPose.d = state.d;
  prevPose.h = state.h;
  prevPose.groundH = state.groundH;
  prevPose.bank = state.bank;
  prevPose.steer = state.steer;
  prevPose.forkComp = state.forkComp;
  prevPose.landingPitch = state.landingPitch;
  prevPose.wheelRot = state.wheelRot;
  prevPose.wipeoutRoll = state.wipeoutRoll;
  prevPose.wipeoutDrop = state.wipeoutDrop;
}

const kbKeys = { left: false, right: false, up: false, down: false, jumpHeld: false };
const keys = { left: false, right: false, up: false, down: false, jumpHeld: false };
const activeTouchPointers = {
  left: new Set(),
  right: new Set(),
  up: new Set(),
  down: new Set(),
  jump: new Set()
};

function syncKeysFromSources() {
  keys.left = kbKeys.left || activeTouchPointers.left.size > 0;
  keys.right = kbKeys.right || activeTouchPointers.right.size > 0;
  keys.up = kbKeys.up || activeTouchPointers.up.size > 0;
  keys.down = kbKeys.down || activeTouchPointers.down.size > 0;
  keys.jumpHeld = kbKeys.jumpHeld;
}

// =========================================================================
// HELPERS: LOADING, FALLBACK, FORMATTING, UI SYNC
// =========================================================================
function setLoadingProgress(fraction, statusText) {
  const pct = Math.round(clamp(fraction, 0, 1) * 100);
  if (elLoadingFill) elLoadingFill.style.width = `${pct}%`;
  if (elLoadingPct) elLoadingPct.textContent = `${pct}%`;
  if (elLoadingRole) elLoadingRole.setAttribute('aria-valuenow', String(pct));
  if (elLoadingStatus && statusText) elLoadingStatus.textContent = statusText;
}

function showWebGLFallback(reason) {
  elLoading.hidden = true;
  elHud.hidden = true;
  elLaunchBar.style.display = 'none';
  elTouch.classList.remove('active', 'racing-visible');
  elWebglReason.textContent = reason || 'This browser or device could not initialize WebGL2 graphics.';
  elWebglFallback.hidden = false;
}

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

function renderLeaderboard(finishedTime = null, ranked = true) {
  const diff = getDiff();
  const list = diff.rivals.map((r) => ({ ...r, you: false, tag: 'CPU' }));
  if (finishedTime != null) {
    list.push({
      name: ranked ? 'YOU (RUN)' : 'YOU (UNRANKED)',
      time: finishedTime,
      you: true,
      tag: ranked ? 'LOCAL' : 'TEST'
    });
  } else if (personalBest != null) {
    list.push({ name: 'YOU (BEST)', time: personalBest, you: true, tag: 'LOCAL' });
  }
  list.sort((a, b) => a.time - b.time);

  if (elLbNote) {
    elLbNote.textContent = `Computer opponents (${diff.label}) · Personal best saved locally`;
  }

  elLbList.innerHTML = list.map((e, i) => `
    <li class="lb-item ${e.you ? 'you' : ''}">
      <span class="lb-name-wrap"><span class="lb-rank">#${i + 1}</span><span>${e.name}</span><span class="${e.you && e.tag === 'LOCAL' ? 'local-tag' : 'cpu-tag'}">${e.tag}</span></span>
      <span>${fmtTime(e.time)}</span>
    </li>
  `).join('');
}

function updateLaunchCopy() {
  const diffLabel = getDiff().label;
  if (settings.autoPedal) {
    elLaunchKicker.textContent = `GENOVA URBAN DH • ${diffLabel} • AUTO-PEDAL ON`;
    elLaunchHead.innerHTML = 'DROP IN — <kbd>W</kbd> / <kbd>SPACE</kbd> OR TAP LAUNCH';
  } else {
    elLaunchKicker.textContent = `GENOVA URBAN DH • ${diffLabel} • MANUAL PEDAL`;
    elLaunchHead.innerHTML = 'HOLD <kbd>W</kbd> TO PEDAL — OR TAP LAUNCH';
  }
}

function syncHudControlsState() {
  btnPause.disabled = state.mode !== 'racing';
}

function hasTouchHardware() {
  return (
    ('ontouchstart' in window) ||
    (navigator.maxTouchPoints > 0) ||
    Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
  );
}

function syncTouchControlsVisibility() {
  const enabled = settings.touchMode === 'on' || (settings.touchMode === 'auto' && hasTouchHardware());
  elTouch.classList.toggle('active', enabled);
  elTouch.classList.toggle('racing-visible', enabled && state.mode === 'racing' && !state.paused && !contextLost);
  elTouchPedal.classList.toggle('hidden', settings.autoPedal);
  elTouchBrake.classList.toggle('hidden', !settings.touchBrake);
}

function clearAllInputs() {
  kbKeys.left = false;
  kbKeys.right = false;
  kbKeys.up = false;
  kbKeys.down = false;
  kbKeys.jumpHeld = false;
  for (const key of Object.keys(activeTouchPointers)) {
    activeTouchPointers[key].clear();
  }
  syncKeysFromSources();
  document.querySelectorAll('.t-btn.pressed').forEach((btn) => btn.classList.remove('pressed'));
}

// =========================================================================
// GRAPHICS PRESETS & DYNAMIC RESOLUTION
// =========================================================================
function detectAutoTier(activeRenderer) {
  let glRendererStr = '';
  try {
    const gl = activeRenderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      glRendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    } else {
      glRendererStr = String(gl.getParameter(gl.RENDERER) || '');
    }
  } catch (e) {}

  if (/swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(glRendererStr)) {
    return 'low';
  }
  const coarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 600;
  const cores = navigator.hardwareConcurrency || 4;
  if (coarse || smallScreen || cores <= 4) {
    return 'medium';
  }
  return 'high';
}

function getEffectiveShadows() {
  return settings.shadows !== null ? settings.shadows : QUALITY_TIERS[effectivePreset].shadows;
}

function getEffectiveMotionBlur() {
  return settings.motionBlur !== null ? settings.motionBlur : QUALITY_TIERS[effectivePreset].motionBlur;
}

function applyResolution(force = false) {
  if (!renderer || !worldCam || !bikeRig || !postFX) return;
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  const tier = QUALITY_TIERS[effectivePreset];
  const baseDpr = Math.min(window.devicePixelRatio || 1, tier.maxDpr);
  const targetDpr = clamp(baseDpr * resScale, 0.5, tier.maxDpr);

  if (!force && Math.abs(targetDpr - appliedDpr) < 0.04) return;
  appliedDpr = targetDpr;
  renderer.setPixelRatio(appliedDpr);
  renderer.setSize(w, h, false);
  worldCam.aspect = w / h;
  worldCam.far = tier.far;
  worldCam.updateProjectionMatrix();
  bikeRig.resize(w, h);
  postFX.setSize(canvas.width, canvas.height);
}

function applyGraphicsConfig(resetScale = true) {
  if (!renderer || !world || !postFX) return;
  const tier = QUALITY_TIERS[effectivePreset];
  if (resetScale) {
    resScale = tier.baseScale;
  } else {
    resScale = clamp(resScale, tier.minScale, tier.maxScale);
  }
  world.setShadowQuality(getEffectiveShadows(), renderer);
  postFX.setSamples(tier.samples);
  applyResolution(true);
  updatePerfReadout();
}

function applyPresetSetting(presetName) {
  settings.preset = presetName;
  settings.shadows = null;
  settings.motionBlur = null;
  if (presetName === 'auto') {
    effectivePreset = detectAutoTier(renderer);
  } else {
    effectivePreset = QUALITY_TIERS[presetName] ? presetName : 'high';
  }
  lowFpsStreak = 0;
  highFpsStreak = 0;
  perfWarmup = 1.0;
  saveSettings();
  applyGraphicsConfig(true);
  syncSettingsUI();
}

function updatePerfReadout() {
  if (!elPerfReadout) return;
  const fps = avgFrameMs > 0.1 ? Math.round(1000 / avgFrameMs) : 0;
  const scalePct = Math.round(resScale * 100);
  const modeLabel = settings.preset === 'auto' ? `AUTO (${effectivePreset.toUpperCase()})` : effectivePreset.toUpperCase();
  elPerfReadout.textContent = `FPS ${fps} · Scale ${scalePct}% · Preset ${modeLabel}`;
}

function updateDynamicRes(frameDt) {
  if (!booted || state.paused || contextLost || state.mode !== 'racing') return;
  const ms = clamp(frameDt * 1000, 1, 120);
  avgFrameMs = avgFrameMs * 0.92 + ms * 0.08;

  if (perfWarmup > 0) {
    perfWarmup -= frameDt;
    return;
  }
  perfCheckTimer += frameDt;
  if (perfCheckTimer < 1.2) return;
  perfCheckTimer = 0;

  if (settings.dynamicRes) {
    const tier = QUALITY_TIERS[effectivePreset];
    if (avgFrameMs > 23.0) {
      highFpsStreak = 0;
      if (resScale > tier.minScale + 0.01) {
        resScale = Math.max(tier.minScale, +(resScale - 0.10).toFixed(2));
        applyResolution(false);
      } else if (settings.preset === 'auto') {
        lowFpsStreak++;
        const idx = TIER_ORDER.indexOf(effectivePreset);
        if (lowFpsStreak >= 2 && idx > 0) {
          effectivePreset = TIER_ORDER[idx - 1];
          lowFpsStreak = 0;
          applyGraphicsConfig(false);
        }
      }
    } else if (avgFrameMs < 15.5) {
      lowFpsStreak = 0;
      highFpsStreak++;
      if (highFpsStreak >= 2 && resScale < tier.maxScale - 0.01) {
        resScale = Math.min(tier.maxScale, +(resScale + 0.08).toFixed(2));
        highFpsStreak = 0;
        applyResolution(false);
      } else if (settings.preset === 'auto' && highFpsStreak >= 3) {
        const idx = TIER_ORDER.indexOf(effectivePreset);
        if (idx < TIER_ORDER.length - 1) {
          effectivePreset = TIER_ORDER[idx + 1];
          highFpsStreak = 0;
          applyGraphicsConfig(false);
        }
      }
    } else {
      lowFpsStreak = Math.max(0, lowFpsStreak - 1);
      highFpsStreak = Math.max(0, highFpsStreak - 1);
    }
  }
  updatePerfReadout();
}

function applyTheme(key) {
  if (!THEME_ORDER.includes(key)) return;
  settings.theme = key;
  saveSettings();
  if (world && bikeRig) {
    const envTex = world.applyTheme(key);
    bikeRig.syncTheme(THEMES[key], envTex);
  }
  syncSettingsUI();
}

function cycleTheme() {
  const nextIdx = (THEME_ORDER.indexOf(settings.theme) + 1) % THEME_ORDER.length;
  applyTheme(THEME_ORDER[nextIdx]);
}

function syncSettingsUI() {
  document.querySelectorAll('#difficulty-group [data-difficulty]').forEach((btn) => {
    const active = btn.dataset.difficulty === settings.difficulty;
    btn.classList.toggle('selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('#preset-group [data-preset]').forEach((btn) => {
    const active = btn.dataset.preset === settings.preset;
    btn.classList.toggle('selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const activeShadow = getEffectiveShadows();
  document.querySelectorAll('#shadow-group [data-shadow]').forEach((btn) => {
    const active = btn.dataset.shadow === activeShadow;
    btn.classList.toggle('selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('#theme-group [data-theme]').forEach((btn) => {
    const active = btn.dataset.theme === settings.theme;
    btn.classList.toggle('selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  document.querySelectorAll('#touch-group [data-touch]').forEach((btn) => {
    const active = btn.dataset.touch === settings.touchMode;
    btn.classList.toggle('selected', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  chkMotionBlur.checked = getEffectiveMotionBlur();
  chkDynRes.checked = settings.dynamicRes;
  chkAutoPedal.checked = settings.autoPedal;
  chkTouchBrake.checked = settings.touchBrake;
  chkSfx.checked = settings.sfx;
  chkMusic.checked = settings.music;
  updateLaunchCopy();
  syncTouchControlsVisibility();
  updatePerfReadout();
}

// =========================================================================
// RACE LIFECYCLE (RESET, START, PAUSE, RESUME, WIPEOUT, FINISH)
// =========================================================================
function requestJump() {
  if (state.mode !== 'racing' || state.paused || contextLost) return;
  state.jumpBufferTimer = getDiff().jumpBuffer;
}

function resetRun(autoStart = false) {
  if (wipeoutModalTimer) {
    clearTimeout(wipeoutModalTimer);
    wipeoutModalTimer = null;
  }
  state.paused = false;
  state.pauseReason = '';
  pauseReturnReason = 'manual';
  if (dlgPause.open) dlgPause.close();
  if (dlgSettings.open) dlgSettings.close();

  state.mode = autoStart ? 'racing' : 'ready';
  state.s = START_S;
  state.d = 0.0;
  state.h = 0.0;
  state.groundH = 0.0;
  state.grounded = true;
  state.speed = autoStart ? 7.8 : 0.0;
  state.latVel = 0.0;
  state.vertVel = 0.0;
  state.steer = 0.0;
  state.bank = 0.0;
  state.forkComp = 0.0;
  state.forkVel = 0.0;
  state.landingPitch = 0.0;
  state.shake = 0.0;
  state.damage = 0.0;
  state.desat = 0.0;
  state.time = 0.0;
  state.topSpeedKmh = 0;
  state.zoneId = 0;
  state.wipeoutRoll = 0.0;
  state.wipeoutDrop = 0.0;
  state.jumpBufferTimer = 0.0;
  state.coyoteTimer = 0.0;
  state.jumpedSinceGround = false;
  state.wallGrind = 0.0;
  state.wallSide = 0;
  state.wallHitCooldown = 0.0;
  state.boostTimer = 0.0;
  state.boostMaxSpeed = getDiff().maxSpeed;
  state.startedFromGate = true;
  state.sectorsVisited = new Set([0]);
  state.riddenDistance = 0.0;
  state.isCompetitive = !isTestParam && !navigator.webdriver;

  accumulator = 0;
  calloutTimer = 0;
  splitTimer = 0;
  elCallout.classList.remove('show');
  elSplit.className = '';

  for (const ob of obstacles) ob.hit = false;
  for (const r of ramps) {
    r.launched = false;
    r.onRamp = false;
    r.timedPop = false;
  }

  snapshotPose();
  clearAllInputs();
  if (audio) audio.setPaused(false);

  elModal.classList.remove('visible');
  elLaunchBar.style.display = autoStart ? 'none' : 'flex';
  elZone.textContent = ZONES[0].name;
  elZoneShort.textContent = ZONES[0].short;
  updateHudReadouts();
  syncHudControlsState();
  syncTouchControlsVisibility();

  if (autoStart && audio) {
    audio.init();
    showCallout('DROP IN!', 'PORTO 27 DESCENT', 1.3);
  }
}

function blurFocusedUiButton() {
  const el = document.activeElement;
  if (el && typeof el.blur === 'function' && (elHud.contains(el) || elLaunchBar.contains(el))) {
    el.blur();
  }
}

function startRace() {
  if (!booted || state.mode !== 'ready' || contextLost) return;
  blurFocusedUiButton();
  if (audio) {
    audio.init();
    audio.setPaused(false);
  }
  state.mode = 'racing';
  state.paused = false;
  state.speed = Math.max(state.speed, 7.2);
  state.startedFromGate = true;
  state.sectorsVisited = new Set([0]);
  state.riddenDistance = 0.0;
  state.isCompetitive = !isTestParam && !navigator.webdriver;
  elLaunchBar.style.display = 'none';
  syncHudControlsState();
  syncTouchControlsVisibility();
  showCallout('DROP IN!', 'PORTO 27 DESCENT', 1.3);
}

function pauseGame(reason = 'manual') {
  if (state.paused && dlgPause.open) return;
  if (state.mode !== 'racing' && reason !== 'settings') return;

  state.paused = true;
  state.pauseReason = reason;
  clearAllInputs();
  if (audio) audio.setPaused(true);
  syncHudControlsState();
  syncTouchControlsVisibility();

  const reasonText = reason === 'visibility'
    ? 'Auto-paused while tab was hidden.'
    : reason === 'context'
      ? 'Graphics context interrupted — ready to resume.'
      : `${ZONES[state.zoneId].name} · ${fmtTime(state.time)}`;
  elPauseReason.textContent = reasonText;

  if (reason !== 'context' && reason !== 'settings' && !dlgPause.open && !dlgSettings.open) {
    dlgPause.showModal();
  }
}

function resumeGame() {
  if (contextLost) return;
  blurFocusedUiButton();
  state.paused = false;
  state.pauseReason = '';
  pauseReturnReason = 'manual';
  wasPausedByContext = false;
  lastNow = performance.now();
  accumulator = 0;
  if (dlgPause.open) dlgPause.close();
  if (audio) audio.setPaused(false);
  syncHudControlsState();
  syncTouchControlsVisibility();
}

function openSettings() {
  syncSettingsUI();
  if (state.mode === 'racing' && !state.paused) {
    pauseReturnReason = 'manual';
    pauseGame('settings');
  } else if (state.mode === 'racing' && state.paused) {
    if (state.pauseReason && state.pauseReason !== 'settings') {
      pauseReturnReason = state.pauseReason;
    }
    state.pauseReason = 'settings';
    clearAllInputs();
  } else {
    clearAllInputs();
  }
  if (dlgPause.open) dlgPause.close();
  if (!dlgSettings.open) dlgSettings.showModal();
}

function triggerWipeout(reason) {
  if (state.mode !== 'racing') return;
  state.mode = 'wipeout';
  state.damage = 0.92;
  state.shake = 0.55;
  state.wallGrind = Math.min(1, state.wallGrind);
  if (audio) audio.playImpact('wipeout');
  syncHudControlsState();
  syncTouchControlsVisibility();

  const pt = sampleTrack(state.s);
  if (particles) {
    particles.burstSparks(pt.x + pt.rx * state.d, pt.y + 0.4, pt.z + pt.rz * state.d, Math.round(22 * QUALITY_TIERS[effectivePreset].particleMult));
  }

  const raceDist = clamp(state.s - START_S, 0, RACE_DISTANCE);
  elResCard.classList.remove('win');
  elResTag.classList.remove('unranked');
  elResTag.textContent = 'RACE STOPPED';
  elResHead.textContent = 'WIPEOUT';
  elResSub.textContent = `${reason} at ${Math.round(state.speed * 3.6)} km/h — ${ZONES[state.zoneId].name}`;
  elStatTime.textContent = fmtTime(state.time);
  elStatSpeed.textContent = `${state.topSpeedKmh} km/h`;
  elStatDist.textContent = `${Math.round((raceDist / RACE_DISTANCE) * 100)}%`;
  renderLeaderboard(null);

  if (wipeoutModalTimer) clearTimeout(wipeoutModalTimer);
  wipeoutModalTimer = setTimeout(() => {
    wipeoutModalTimer = null;
    if (state.mode === 'wipeout') elModal.classList.add('visible');
  }, 540);
}

function triggerFinish(prevS, prevTime) {
  if (state.mode !== 'racing') return;
  const seg = state.s - prevS;
  if (seg > 0.0001 && prevS < FINISH_S) {
    const frac = clamp((FINISH_S - prevS) / seg, 0, 1);
    state.time = prevTime + (state.time - prevTime) * frac;
  }
  state.s = FINISH_S;
  state.mode = 'finished';
  if (audio) audio.playWin();
  syncHudControlsState();
  syncTouchControlsVisibility();

  const finPt = sampleTrack(FINISH_S);
  if (particles) {
    particles.burstConfetti(finPt.x, finPt.y, finPt.z, Math.round(90 * QUALITY_TIERS[effectivePreset].particleMult));
  }

  const allSectorsVisited = [1, 2, 3, 4, 5].every((z) => state.sectorsVisited.has(z));
  const competitiveValid = Boolean(
    state.isCompetitive &&
    state.startedFromGate &&
    !navigator.webdriver &&
    state.riddenDistance >= RACE_DISTANCE * 0.95 &&
    state.time >= 45.0 &&
    allSectorsVisited
  );

  let isPB = false;
  if (competitiveValid && (personalBest == null || state.time < personalBest)) {
    personalBest = state.time;
    isPB = true;
    try { localStorage.setItem(getDiff().pbKey, String(personalBest)); } catch (e) {}
    renderPB();
  }

  elResCard.classList.add('win');
  elResTag.classList.toggle('unranked', !competitiveValid);
  if (!competitiveValid) {
    elResTag.textContent = 'UNRANKED TEST RUN';
    elResSub.textContent = `Finish reached (${fmtTime(state.time)}) — score not recorded for leaderboard.`;
  } else {
    elResTag.textContent = isPB ? 'NEW COURSE RECORD!' : 'STAGE COMPLETE';
    elResSub.textContent = `Porto 27 Crossed — Official Time ${fmtTime(state.time)}`;
  }
  elResHead.textContent = 'FINISHED!';
  elStatTime.textContent = fmtTime(state.time);
  elStatSpeed.textContent = `${state.topSpeedKmh} km/h`;
  elStatDist.textContent = '100%';
  renderLeaderboard(state.time, competitiveValid);
  updateHudReadouts();
  elModal.classList.add('visible');
}

// =========================================================================
// FULLSCREEN HELPER
// =========================================================================
function isFullscreenSupported() {
  return Boolean(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
}

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

async function toggleFullscreen() {
  try {
    if (getFullscreenElement()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    } else if (document.documentElement.webkitRequestFullscreen) {
      document.documentElement.webkitRequestFullscreen();
    }
  } catch (e) {}
  syncFullscreenUI();
}

function syncFullscreenUI() {
  const supported = isFullscreenSupported();
  btnFullscreen.hidden = !supported;
  btnPauseFullscreen.hidden = !supported;
  const active = Boolean(getFullscreenElement());
  btnFullscreen.setAttribute('aria-pressed', String(active));
  btnFullscreen.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
  if (elFullscreenLbl) elFullscreenLbl.textContent = active ? ' Exit' : ' Full';
  btnPauseFullscreen.textContent = active ? '⛶ EXIT FULLSCREEN' : '⛶ FULLSCREEN';
}
const handleFullscreenChange = () => {
  syncFullscreenUI();
  applyResolution(true);
};
document.addEventListener('fullscreenchange', handleFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
syncFullscreenUI();

// =========================================================================
// DIALOG FALLBACKS & EVENT LISTENERS
// =========================================================================
// Progressive-enhancement fallback for <dialog closedby="any">
if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
  const isOutside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e, dialog); });
    dialog.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e, dialog)) dialog.close(); });
  }
}

dlgPause.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (state.paused && state.pauseReason !== 'settings' && !dlgSettings.open && !contextLost) {
    resumeGame();
  }
});

dlgPause.addEventListener('close', () => {
  dlgPause.returnValue = '';
  // If closed via Esc/API without opening settings and context is fine, resume cleanly
  if (state.paused && state.pauseReason !== 'settings' && !dlgSettings.open && !contextLost) {
    resumeGame();
  }
});

dlgSettings.addEventListener('close', () => {
  dlgSettings.returnValue = '';
  if (state.mode === 'racing' && state.paused && state.pauseReason === 'settings' && !contextLost) {
    state.pauseReason = pauseReturnReason || 'manual';
    elPauseReason.textContent = state.pauseReason === 'visibility'
      ? 'Auto-paused while tab was hidden.'
      : state.pauseReason === 'context'
        ? 'Graphics context interrupted — ready to resume.'
        : `${ZONES[state.zoneId].name} · ${fmtTime(state.time)}`;
    dlgPause.showModal();
  }
});

btnPause.addEventListener('click', () => {
  if (state.mode === 'racing') {
    if (state.paused) resumeGame();
    else pauseGame('manual');
  }
});
btnSettings.addEventListener('click', openSettings);
btnFullscreen.addEventListener('click', toggleFullscreen);
btnRetryTop.addEventListener('click', () => resetRun(true));

document.getElementById('btn-launch').addEventListener('click', startRace);
document.getElementById('btn-modal-retry').addEventListener('click', () => resetRun(true));
document.getElementById('btn-modal-theme').addEventListener('click', cycleTheme);
document.getElementById('btn-modal-settings').addEventListener('click', openSettings);

btnPauseResume.addEventListener('click', resumeGame);
btnPauseRestart.addEventListener('click', () => resetRun(true));
btnPauseSettings.addEventListener('click', openSettings);
btnPauseFullscreen.addEventListener('click', toggleFullscreen);
btnSettingsClose.addEventListener('click', () => dlgSettings.close());

document.getElementById('btn-webgl-retry').addEventListener('click', () => window.location.reload());
document.getElementById('btn-context-reload').addEventListener('click', () => window.location.reload());

// Settings Controls
document.querySelectorAll('#difficulty-group [data-difficulty]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const d = btn.dataset.difficulty;
    if (!DIFF_ORDER.includes(d) || d === settings.difficulty) return;
    settings.difficulty = d;
    if (state.mode === 'racing') {
      // Mid-race difficulty changes invalidate competitive PB submission
      state.isCompetitive = false;
      if (state.boostTimer <= 0) state.boostMaxSpeed = getDiff().maxSpeed;
    } else if (state.mode === 'ready') {
      state.boostMaxSpeed = getDiff().maxSpeed;
    }
    saveSettings();
    loadPB();
    renderPB();
    renderLeaderboard(null);
    syncSettingsUI();
  });
});
document.querySelectorAll('#preset-group [data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => applyPresetSetting(btn.dataset.preset));
});
document.querySelectorAll('#shadow-group [data-shadow]').forEach((btn) => {
  btn.addEventListener('click', () => {
    settings.shadows = btn.dataset.shadow;
    saveSettings();
    if (world && renderer) world.setShadowQuality(settings.shadows, renderer);
    syncSettingsUI();
  });
});
document.querySelectorAll('#theme-group [data-theme]').forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
});
document.querySelectorAll('#touch-group [data-touch]').forEach((btn) => {
  btn.addEventListener('click', () => {
    settings.touchMode = btn.dataset.touch;
    saveSettings();
    syncSettingsUI();
  });
});
chkMotionBlur.addEventListener('change', () => {
  settings.motionBlur = chkMotionBlur.checked;
  saveSettings();
  syncSettingsUI();
});
chkDynRes.addEventListener('change', () => {
  settings.dynamicRes = chkDynRes.checked;
  if (!settings.dynamicRes && booted) {
    resScale = QUALITY_TIERS[effectivePreset].baseScale;
    lowFpsStreak = 0;
    highFpsStreak = 0;
    applyResolution(true);
  }
  saveSettings();
  syncSettingsUI();
});
chkAutoPedal.addEventListener('change', () => {
  settings.autoPedal = chkAutoPedal.checked;
  saveSettings();
  syncSettingsUI();
});
chkTouchBrake.addEventListener('change', () => {
  settings.touchBrake = chkTouchBrake.checked;
  saveSettings();
  syncSettingsUI();
});
chkSfx.addEventListener('change', () => {
  settings.sfx = chkSfx.checked;
  if (audio) {
    if (settings.sfx) audio.init();
    audio.setSfxEnabled(settings.sfx);
    if (state.paused) audio.setPaused(true);
  }
  saveSettings();
});
chkMusic.addEventListener('change', () => {
  settings.music = chkMusic.checked;
  if (audio) {
    if (settings.music) audio.init();
    audio.setMusicEnabled(settings.music);
    if (state.paused) audio.setPaused(true);
  }
  saveSettings();
});

// Keyboard Controls
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    if (!dlgSettings.open && !dlgPause.open) e.preventDefault();
  }
  if (dlgSettings.open) return;

  if (e.code === 'KeyP' && !e.repeat) {
    if (state.mode === 'racing') {
      if (state.paused) resumeGame();
      else pauseGame('manual');
    }
    return;
  }
  if (e.code === 'KeyR' && !e.repeat) {
    resetRun(true);
    return;
  }
  if (e.code === 'Escape' && !e.repeat && state.mode === 'racing') {
    e.preventDefault();
    if (state.paused) {
      if (!contextLost) resumeGame();
    } else if (!dlgPause.open) {
      pauseGame('manual');
    }
    return;
  }
  if (dlgPause.open) return;

  if (e.code === 'KeyA' || e.code === 'ArrowLeft') { kbKeys.left = true; syncKeysFromSources(); }
  if (e.code === 'KeyD' || e.code === 'ArrowRight') { kbKeys.right = true; syncKeysFromSources(); }
  if (e.code === 'KeyW' || e.code === 'ArrowUp') {
    kbKeys.up = true;
    syncKeysFromSources();
    if (state.mode === 'ready' && !e.repeat) startRace();
  }
  if (e.code === 'KeyS' || e.code === 'ArrowDown') { kbKeys.down = true; syncKeysFromSources(); }
  if (e.code === 'Space') {
    if (!e.repeat && !kbKeys.jumpHeld) {
      kbKeys.jumpHeld = true;
      syncKeysFromSources();
      if (state.mode === 'ready') {
        startRace();
      } else {
        requestJump();
      }
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') { kbKeys.left = false; syncKeysFromSources(); }
  if (e.code === 'KeyD' || e.code === 'ArrowRight') { kbKeys.right = false; syncKeysFromSources(); }
  if (e.code === 'KeyW' || e.code === 'ArrowUp') { kbKeys.up = false; syncKeysFromSources(); }
  if (e.code === 'KeyS' || e.code === 'ArrowDown') { kbKeys.down = false; syncKeysFromSources(); }
  if (e.code === 'Space') { kbKeys.jumpHeld = false; syncKeysFromSources(); }
});

// Visibility / Focus Auto-Pause & Stuck-Key Safety
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearAllInputs();
    if (state.mode === 'racing' && !state.paused) {
      pauseGame('visibility');
    }
  } else {
    lastNow = performance.now();
  }
});

window.addEventListener('pagehide', () => {
  clearAllInputs();
  if (state.mode === 'racing' && !state.paused) {
    pauseGame('visibility');
  }
});

window.addEventListener('blur', clearAllInputs);

// Multi-Touch Pointer Bindings
const touchSyncFns = [];
function bindTouchPointer(id, action, isJump = false) {
  const el = document.getElementById(id);
  const pool = activeTouchPointers[action];

  const syncPressed = () => {
    const active = pool.size > 0;
    el.classList.toggle('pressed', active);
    if (!isJump) syncKeysFromSources();
  };
  touchSyncFns.push({ pool, syncPressed });

  const down = (ev) => {
    ev.preventDefault();
    if (audio) audio.init();
    if (el.setPointerCapture && ev.pointerId != null) {
      try { el.setPointerCapture(ev.pointerId); } catch (e) {}
    }
    const wasEmpty = pool.size === 0;
    pool.add(ev.pointerId ?? 'mouse');
    syncPressed();
    if (isJump && wasEmpty) {
      requestJump();
    }
  };

  const up = (ev) => {
    pool.delete(ev.pointerId ?? 'mouse');
    syncPressed();
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}

bindTouchPointer('t-left', 'left', false);
bindTouchPointer('t-right', 'right', false);
bindTouchPointer('t-pedal', 'up', false);
bindTouchPointer('t-brake', 'down', false);
bindTouchPointer('t-jump', 'jump', true);

const releaseGlobalTouchPointer = (ev) => {
  const pid = ev.pointerId ?? 'mouse';
  for (const entry of touchSyncFns) {
    if (entry.pool.delete(pid)) entry.syncPressed();
  }
};
window.addEventListener('pointerup', releaseGlobalTouchPointer);
window.addEventListener('pointercancel', releaseGlobalTouchPointer);
elTouch.addEventListener('contextmenu', (ev) => ev.preventDefault());

window.addEventListener('resize', () => applyResolution(true));
window.addEventListener('orientationchange', () => setTimeout(() => applyResolution(true), 80));

// =========================================================================
// FIXED-TIMESTEP PHYSICS
// =========================================================================
function stepPhysics(dt) {
  if (calloutTimer > 0) {
    calloutTimer -= dt;
    if (calloutTimer <= 0) elCallout.classList.remove('show');
  }
  if (splitTimer > 0) {
    splitTimer -= dt;
    if (splitTimer <= 0) elSplit.className = '';
  }

  const diff = getDiff();
  state.damage = Math.max(0, state.damage - dt * 2.1);
  state.shake = Math.max(0, state.shake - dt * 2.4);
  state.wallHitCooldown = Math.max(0, state.wallHitCooldown - dt);
  state.boostTimer = Math.max(0, state.boostTimer - dt);
  if (state.boostTimer <= 0) state.boostMaxSpeed = lerp(state.boostMaxSpeed, diff.maxSpeed, Math.min(1, dt * 3.5));

  // Damped spring-damper fork suspension
  const springForce = -130 * state.forkComp - 14 * state.forkVel;
  state.forkVel += springForce * dt;
  state.forkComp = clamp(state.forkComp + state.forkVel * dt, -0.08, 0.24);
  state.landingPitch = lerp(state.landingPitch, 0, Math.min(1, dt * 9.5));

  const effectivePedal = (settings.autoPedal || keys.up) && !keys.down;

  if (state.mode === 'wipeout') {
    state.speed = Math.max(0, state.speed - 22 * dt);
    state.s = Math.min(FINISH_S - 2, state.s + state.speed * dt);
    state.wipeoutRoll = lerp(state.wipeoutRoll, 1.12, dt * 6.5);
    state.wipeoutDrop = lerp(state.wipeoutDrop, 0.85, dt * 6.5);
    state.desat = lerp(state.desat, 0.65, dt * 3.0);
    if (audio) audio.update(dt, state, false, false, false, false, false);
    return;
  }

  if (state.mode !== 'racing') {
    if (audio) audio.update(dt, state, false, false, false, false, false);
    return;
  }

  const prevS = state.s;
  const prevD = state.d;
  const prevH = state.h;
  const prevTime = state.time;

  state.time += dt;
  state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);

  const pt = sampleTrack(state.s);
  state.sectorsVisited.add(pt.zoneId);

  if (pt.zoneId !== state.zoneId) {
    state.zoneId = pt.zoneId;
    const z = ZONES[pt.zoneId];
    elZone.textContent = z.name;
    elZoneShort.textContent = z.short;
    showCallout(z.name, z.sub, 1.85);
    if (pt.zoneId >= 2) showSplit(state.time - SECTOR_PAR[pt.zoneId]);
  }

  // Slope gravity + pedal/auto-pedal - brake - aerodynamic drag
  const grav = pt.slope * 36.5 * diff.gravMult;
  const pedal = effectivePedal ? diff.pedalAccel : 0;
  const brake = keys.down ? 24.0 : 0;
  const drag = 0.0112 * state.speed * state.speed + 0.14 * state.speed;
  const minSpeed = state.wallGrind < 0.25 ? 4.4 : 1.5;
  const maxSpeed = state.boostTimer > 0 ? state.boostMaxSpeed : diff.maxSpeed;

  state.speed = clamp(state.speed + (grav + pedal - brake - drag) * dt, minSpeed, maxSpeed);
  const kmh = Math.round(state.speed * 3.6);
  if (kmh > state.topSpeedKmh) state.topSpeedKmh = kmh;

  // Steering + grip + centrifugal bend pull (damped while airborne so ramp launches stay controllable)
  const steerIn = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  state.steer = lerp(state.steer, steerIn, Math.min(1, dt * 11));
  const airborne = (state.h - state.groundH) > 0.08;
  const grip = airborne ? diff.airGrip : (keys.down ? 1.24 : 1.0);
  const targetLat = state.steer * (5.8 + state.speed * 0.2) * grip;
  const centMult = airborne ? diff.airCentrifugalMult : diff.centrifugalMult;
  const centrifugal = -pt.curv * state.speed * state.speed * 0.32 * centMult;
  const latResp = airborne ? 5.5 : 9.5;
  state.latVel = lerp(state.latVel, targetLat + centrifugal, Math.min(1, dt * latResp));

  state.s += state.speed * dt;
  state.riddenDistance += state.speed * dt;
  state.d += state.latVel * dt;

  // Jump ramps with horizontal alignment & timed lip-pop reward
  let groundH = 0;
  for (const r of ramps) {
    const rEnd = r.s + r.len;
    const sweptOverlap = state.s >= r.s && prevS <= rEnd;
    const latInside = Math.abs(state.d - r.d) <= r.width * 0.52;

    if (!sweptOverlap || !latInside) {
      if (state.s < r.s || state.s > rEnd || !latInside) r.onRamp = false;
      continue;
    }

    const p = clamp((state.s - r.s) / r.len, 0, 1);
    const rampH = p * r.height;
    const canRideRamp = r.onRamp || p <= 0.30 || state.h >= rampH - 0.38;

    if (!canRideRamp) continue;
    const nearRampDeck = state.h <= rampH + 0.25;
    r.onRamp = state.h <= rampH + 0.35;
    groundH = Math.max(groundH, rampH);

    const align = clamp(1 - Math.abs(state.d - r.d) / (r.width * 0.5), 0, 1);
    const timedLipPop = p >= 0.62 && state.jumpBufferTimer > 0 && nearRampDeck && !state.jumpedSinceGround;
    const lipCross = (p >= 0.85 || (prevS < rEnd && state.s >= r.s + r.len * 0.85)) && nearRampDeck;

    if (!r.launched && (timedLipPop || lipCross)) {
      const timedPop = timedLipPop || (nearRampDeck && !state.jumpedSinceGround && state.jumpBufferTimer > 0);
      r.launched = true;
      r.timedPop = timedPop;
      state.jumpBufferTimer = 0;
      state.coyoteTimer = 0;
      state.jumpedSinceGround = true;

      const alignMult = 0.72 + 0.28 * align;
      const baseVert = (6.1 + state.speed * 0.19) * alignMult;
      const popBonusV = timedPop ? 1.85 : 0;
      state.vertVel = baseVert + popBonusV;
      state.forkComp = -0.05;
      state.forkVel = -0.45;

      const speedAdd = (1.1 + 1.5 * align) + (timedPop ? 2.1 : 0);
      state.boostTimer = Math.max(state.boostTimer, timedPop && align >= 0.65 ? 2.4 : (align >= 0.65 ? 1.6 : 0.8));
      const deltas = diff.boostDeltas || [0.9, 2.3, 3.5];
      const boostDelta = timedPop && align >= 0.65 ? deltas[2] : (align >= 0.65 ? deltas[1] : deltas[0]);
      state.boostMaxSpeed = Math.max(state.boostMaxSpeed, diff.maxSpeed + boostDelta);
      state.speed = Math.min(state.boostMaxSpeed, state.speed + speedAdd);

      if (align < 0.35) {
        state.latVel += Math.sign(state.d - r.d || 1) * 1.4;
      } else if (align >= 0.55) {
        state.latVel *= 0.55;
      }

      if (align >= 0.70 && timedPop) {
        showCallout('PERFECT LAUNCH!', 'CENTER LINE + TIMED POP', 1.45);
        if (audio) audio.playRampBoost(true);
      } else if (timedPop) {
        showCallout('TIMED POP!', 'AIR BOOST', 1.3);
        if (audio) audio.playRampBoost(true);
      } else if (align >= 0.70) {
        showCallout('CLEAN LINE!', 'CENTER RAMP BOOST', 1.3);
        if (audio) audio.playRampBoost(false);
      } else if (align < 0.35) {
        showCallout('EDGE CLIP', 'OFF-CENTER LAUNCH', 1.1);
        if (audio) audio.playJump();
      } else {
        showCallout('BIG AIR!', 'RAMP BOOST', 1.2);
        if (audio) audio.playRampBoost(false);
      }
    }
  }

  // Grounding, coyote time, one-jump-per-press, midpoint jump integration
  const wasAirborne = state.h > groundH + 0.002 || Math.abs(state.vertVel) > 0.05;
  const onSurfaceNow = state.h <= groundH + 0.002 && Math.abs(state.vertVel) <= 0.05;

  if (onSurfaceNow) {
    state.coyoteTimer = diff.coyote;
    state.jumpedSinceGround = false;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  if (state.jumpBufferTimer > 0 && (onSurfaceNow || state.coyoteTimer > 0) && !state.jumpedSinceGround) {
    state.vertVel = diff.jumpVel;
    state.jumpBufferTimer = 0;
    state.coyoteTimer = 0;
    state.jumpedSinceGround = true;
    state.forkComp = -0.05;
    state.forkVel = -0.45;
    if (audio) audio.playJump();
  }

  if (!onSurfaceNow || state.vertVel > 0) {
    const prevVertVel = state.vertVel;
    const g = state.vertVel > 0 ? GRAVITY_UP : GRAVITY_DOWN;
    const nextV = state.vertVel - g * dt;
    state.h += (state.vertVel + nextV) * 0.5 * dt;
    state.vertVel = nextV;

    if (state.h <= groundH) {
      state.h = groundH;
      const imp = Math.abs(prevVertVel);
      if (wasAirborne && imp > 1.5) {
        state.forkVel += clamp(imp * 0.42, 0.55, 3.8);
        state.landingPitch = -clamp(imp * 0.014, 0.02, 0.14);
        state.shake = Math.max(state.shake, clamp((imp - 2.0) * 0.016, 0, 0.18));
        if (audio) audio.playLanding(clamp(imp / 9.5, 0.2, 1.0));
        if (particles && imp > 3.2) {
          const dustCnt = Math.round((imp > 6.5 ? 16 : 8) * QUALITY_TIERS[effectivePreset].particleMult);
          if (dustCnt > 0) particles.burstDust(pt.x + pt.rx * state.d, pt.y + groundH + 0.15, pt.z + pt.rz * state.d, dustCnt);
        }
      }
      state.vertVel = 0;
      state.jumpedSinceGround = false;
      state.coyoteTimer = diff.coyote;

      // Consume any pre-landing buffered jump right on touchdown so rapid hops never get dropped
      if (state.jumpBufferTimer > 0) {
        state.vertVel = diff.jumpVel;
        state.jumpBufferTimer = 0;
        state.coyoteTimer = 0;
        state.jumpedSinceGround = true;
        state.forkComp = -0.05;
        state.forkVel = -0.45;
        if (audio) audio.playJump();
      }
    }
  } else {
    state.h = groundH;
    if (pt.isStairs) {
      state.shake = Math.max(state.shake, 0.072);
      state.forkComp = Math.max(state.forkComp, 0.055 * Math.abs(Math.sin(state.s * 3.8)));
    }
    if (particles && keys.down && state.speed > 10 && Math.random() < 0.25 * QUALITY_TIERS[effectivePreset].particleMult) {
      particles.burstDust(pt.x + pt.rx * state.d, pt.y + groundH + 0.08, pt.z + pt.rz * state.d, 1);
    }
  }

  state.groundH = groundH;
  state.grounded = state.h <= groundH + 0.002 && Math.abs(state.vertVel) <= 0.05;

  // Wall collision & anti-wall-riding scrape accumulation
  const margin = pt.halfW - 0.44;
  if (Math.abs(state.d) >= margin) {
    const side = Math.sign(state.d);
    const latImp = Math.abs(state.latVel);
    const padded = hasCrashPad(state.s, side);
    state.d = side * margin;

    if (!padded && latImp > diff.wallSlamLatImp && state.speed > diff.wallSlamSpeed) {
      triggerWipeout('Wall Slam');
      return;
    }

    if (state.wallHitCooldown <= 0) {
      state.wallGrind += (padded ? 0.24 : 0.36) * diff.wallGrindMult;
      state.wallHitCooldown = 0.18;
      state.wallSide = side;
      state.latVel = -side * Math.max(padded ? 3.5 : 2.3, latImp * 0.46);
      state.speed = Math.max(1.5, state.speed * (padded ? 0.88 : 0.78));
      state.damage = Math.max(state.damage, padded ? 0.22 : 0.36);
      state.shake = Math.max(state.shake, padded ? 0.14 : 0.18);
      if (audio) audio.playImpact(padded ? 'pad' : 'graze');
      if (particles && !padded) {
        const sparkCnt = Math.round(10 * QUALITY_TIERS[effectivePreset].particleMult);
        if (sparkCnt > 0) particles.burstSparks(pt.x + pt.rx * state.d, pt.y + state.h + 0.5, pt.z + pt.rz * state.d, sparkCnt);
      }
    } else {
      state.latVel = -side * Math.max(2.0, latImp * 0.35);
    }
  }

  // Continuous wall-grinding penalty while holding steering toward the wall
  if (
    state.wallSide !== 0 &&
    Math.abs(state.d) > margin - 0.22 &&
    Math.sign(state.d) === state.wallSide &&
    steerIn * state.wallSide > 0
  ) {
    const nearPad = hasCrashPad(state.s, state.wallSide);
    state.wallGrind += (nearPad ? 0.55 : 0.95) * diff.wallGrindMult * dt;
    state.speed = Math.max(1.5, state.speed - 12.0 * dt);
    state.damage = Math.max(state.damage, state.wallGrind * 0.48);
    state.shake = Math.max(state.shake, 0.08 + state.wallGrind * 0.12);
  } else if ((Math.abs(state.d) < margin - 0.28 && steerIn * state.wallSide <= 0) || steerIn * state.wallSide < 0) {
    state.wallGrind = Math.max(0, state.wallGrind - 0.60 * dt);
    if (state.wallGrind === 0) state.wallSide = 0;
  }

  if (state.wallGrind >= 1.0) {
    triggerWipeout(hasCrashPad(state.s, state.wallSide) ? 'Barrier Snag' : 'Wall Scrape — Handlebar Snag');
    return;
  }

  // Swept street bin obstacle collision
  const segLen = state.s - prevS;
  for (const ob of obstacles) {
    if (ob.hit) continue;
    const obMin = ob.s - 0.72;
    const obMax = ob.s + 0.72;
    if (state.s < obMin || prevS > obMax) continue;

    const sampleT = segLen > 0.0001 ? clamp((ob.s - prevS) / segLen, 0, 1) : 1;
    const dAt = lerp(prevD, state.d, sampleT);
    const hAt = lerp(prevH, state.h, sampleT);

    if (Math.abs(dAt - ob.d) < ob.radius + 0.36 && hAt < 0.96) {
      ob.hit = true;
      if (state.speed > diff.binWipeoutSpeed) {
        triggerWipeout('Street Bin Crash');
        return;
      } else {
        state.speed = Math.max(1.5, state.speed * 0.45);
        state.wallGrind = Math.min(0.95, state.wallGrind + 0.45);
        state.damage = 0.45;
        state.shake = 0.24;
        if (audio) audio.playImpact('graze');
      }
    }
  }

  if (state.s >= FINISH_S) {
    triggerFinish(prevS, prevTime);
    return;
  }

  state.bank = lerp(state.bank, -state.steer * 0.22 - pt.curv * state.speed * 0.012 + pt.bank * 0.5, Math.min(1, dt * 10));
  state.wheelRot += (state.speed / 0.30) * dt;
  if (effectivePedal && onSurfaceNow) state.pedalPhase += dt * 11.5;

  if (audio) {
    audio.update(dt, state, effectivePedal, keys.down, pt.isStairs, pt.zoneId === 2 || pt.zoneId === 5, pt.zoneId === 4);
  }
}

// =========================================================================
// RENDER & MAIN LOOP
// =========================================================================
const eyeVec = new THREE.Vector3();
const targetVec = new THREE.Vector3();
const upVec = new THREE.Vector3();
const interpState = { ...state };

function updateHudReadouts() {
  const raceDist = clamp(state.s - START_S, 0, RACE_DISTANCE);
  elTime.textContent = fmtTime(state.time);
  const kmh = Math.round(state.speed * 3.6);
  elSpeed.textContent = String(kmh);
  elSpeedBar.style.width = `${clamp((kmh / 90) * 100, 0, 100).toFixed(0)}%`;
  elDist.textContent = `${Math.round(raceDist)} / ${RACE_DISTANCE} M`;
  elProg.style.width = `${clamp((raceDist / RACE_DISTANCE) * 100, 0, 100).toFixed(1)}%`;
}

function renderFrame(alpha, dtForRig) {
  if (!booted || contextLost || !renderer || !world || !bikeRig || !postFX) return;

  const rS = lerp(prevPose.s, state.s, alpha);
  const rD = lerp(prevPose.d, state.d, alpha);
  const rH = lerp(prevPose.h, state.h, alpha);
  const rGroundH = lerp(prevPose.groundH, state.groundH, alpha);
  const rBank = lerp(prevPose.bank, state.bank, alpha);
  const rSteer = lerp(prevPose.steer, state.steer, alpha);
  const rFork = lerp(prevPose.forkComp, state.forkComp, alpha);
  const rPitch = lerp(prevPose.landingPitch, state.landingPitch, alpha);
  const rWheel = lerp(prevPose.wheelRot, state.wheelRot, alpha);
  const rWipeRoll = lerp(prevPose.wipeoutRoll, state.wipeoutRoll, alpha);
  const rWipeDrop = lerp(prevPose.wipeoutDrop, state.wipeoutDrop, alpha);

  const pt = sampleTrack(rS);
  const ptAhead = sampleTrack(rS + 12.0);
  const speedNorm = clamp((state.speed - 11.0) / 13.5, 0, 1);

  worldCam.fov = 68 + clamp(state.speed / 24, 0, 1) * 18;
  worldCam.updateProjectionMatrix();

  const sx = (Math.random() - 0.5) * state.shake * 0.22;
  const sy = (Math.random() - 0.5) * state.shake * 0.20;
  const effectivePedal = (settings.autoPedal || keys.up) && !keys.down;
  const rGrounded = (rH - rGroundH) < 0.06;
  const pedalBob = (effectivePedal && state.mode === 'racing' && !state.paused && rGrounded)
    ? Math.sin(state.pedalPhase) * 0.025
    : 0;

  eyeVec.set(
    pt.x + pt.rx * (rD + sx),
    pt.y + 1.48 + rH - rWipeDrop - rFork * 0.45 + pedalBob + sy,
    pt.z + pt.rz * (rD + sx)
  );
  targetVec.set(
    ptAhead.x + ptAhead.rx * (rD * 0.55 + rSteer * 1.1),
    ptAhead.y + 1.18 + rH * 0.35 - rWipeDrop * 0.85,
    ptAhead.z + ptAhead.rz * (rD * 0.55 + rSteer * 1.1)
  );
  const roll = rBank + rWipeRoll;
  upVec.set(pt.rx * Math.sin(roll), Math.cos(roll), pt.rz * Math.sin(roll)).normalize();

  worldCam.position.copy(eyeVec);
  worldCam.up.copy(upVec);
  worldCam.lookAt(targetVec);

  world.updateSunFollow(eyeVec);

  interpState.mode = state.mode;
  interpState.s = rS;
  interpState.h = rH;
  interpState.groundH = rGroundH;
  interpState.grounded = rGrounded;
  interpState.steer = rSteer;
  interpState.forkComp = rFork;
  interpState.landingPitch = rPitch;
  interpState.wheelRot = rWheel;
  interpState.pedalPhase = state.pedalPhase;
  interpState.vertVel = state.vertVel;
  interpState.wallGrind = state.wallGrind;
  interpState.time = state.time;

  bikeRig.update(interpState, effectivePedal, keys.down, dtForRig, pt.isStairs);

  const tier = QUALITY_TIERS[effectivePreset];
  postFX.render(world.scene, worldCam, bikeRig, {
    speedNorm: state.mode === 'racing' ? speedNorm : 0,
    exposure: THEMES[settings.theme].exposure,
    shake: state.shake,
    damage: state.damage,
    desat: state.desat,
    time: simTime,
    motionBlur: getEffectiveMotionBlur(),
    bloom: tier.bloom,
    effects: tier.effects,
    showBike: state.mode !== 'wipeout' || rWipeRoll < 0.72
  });

  updateHudReadouts();
}

function advanceSimulation(frameDt, doRender = true) {
  const clampedDt = clamp(frameDt, 0, MAX_FRAME_DT);
  if (!state.paused && !contextLost && !document.hidden) {
    accumulator += clampedDt;
    let steps = 0;
    const STEP_EPS = 1e-9;
    while (accumulator + STEP_EPS >= FIXED_DT && steps < MAX_SUBSTEPS) {
      snapshotPose();
      stepPhysics(FIXED_DT);
      if (particles) particles.update(FIXED_DT);
      simTime += FIXED_DT;
      accumulator = Math.max(0, accumulator - FIXED_DT);
      steps++;
    }
    if (steps === MAX_SUBSTEPS) accumulator = 0;
    if (doRender && world) world.updateWorld(simTime, QUALITY_TIERS[effectivePreset].crowdStride);
    if (doRender) updateDynamicRes(clampedDt);
  }
  if (doRender) {
    const alpha = clamp(accumulator / FIXED_DT, 0, 1);
    renderFrame(alpha, clampedDt);
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  if (!booted || virtualTimeMode) {
    lastNow = now;
    return;
  }
  const frameDt = Math.max(0, (now - lastNow) / 1000);
  lastNow = now;
  advanceSimulation(frameDt);
}

// =========================================================================
// SAFE WEBGL2 INITIALIZATION & CONTEXT RECOVERY
// =========================================================================
function initRenderer() {
  canvas.addEventListener('webglcontextcreationerror', (e) => {
    lastContextCreationErr = e.statusMessage || 'WebGL2 context creation was refused by the GPU driver.';
  });

  if (typeof WebGL2RenderingContext === 'undefined') {
    throw new Error('Your browser does not support WebGL2.');
  }

  let r = null;
  let firstErr = null;
  try {
    r = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
  } catch (err) {
    firstErr = err;
    try {
      r = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'default'
      });
    } catch (err2) {
      throw new Error(lastContextCreationErr || err2?.message || firstErr?.message || 'Unable to create WebGL2 context.');
    }
  }

  const gl = r.getContext();
  if (!r.capabilities.isWebGL2 || !gl || gl.isContextLost()) {
    try { r.dispose(); } catch (e) {}
    throw new Error(lastContextCreationErr || 'WebGL2 is required, but only WebGL1 or a lost context was returned.');
  }

  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  return r;
}

function attachContextHandlers() {
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    wasPausedByContext = state.mode === 'racing' && !state.paused;
    if (state.mode === 'racing' && !state.paused) {
      pauseGame('context');
    } else {
      clearAllInputs();
    }
    if (dlgPause.open) dlgPause.close();
    elContextLost.hidden = false;
    syncTouchControlsVisibility();
  });

  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    try {
      markTexturesDirty(textures);
      const freshEnv = world.onContextRestored(renderer);
      bikeRig.syncTheme(THEMES[settings.theme], freshEnv);
      postFX.recreate();
      applyGraphicsConfig(false);
      elContextLost.hidden = true;
      lastNow = performance.now();
      accumulator = 0;
      renderFrame(0, 0);
      if (wasPausedByContext && state.mode === 'racing') {
        elPauseReason.textContent = 'Graphics context restored — ready to resume.';
        if (!dlgPause.open && !dlgSettings.open) dlgPause.showModal();
      }
      syncTouchControlsVisibility();
    } catch (err) {
      showWebGLFallback(`Failed to restore WebGL2 resources: ${err?.message || 'unknown error'}`);
    }
  });
}

async function boot() {
  setLoadingProgress(0.05, 'Checking WebGL2 graphics…');
  try {
    renderer = initRenderer();
  } catch (err) {
    console.error('WebGL2 init failed:', err);
    showWebGLFallback(err?.message || 'WebGL2 could not be initialized on this device.');
    return;
  }

  setLoadingProgress(0.12, 'WebGL2 ready — generating PBR textures…');
  attachContextHandlers();

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  textures = await createPBRTexturesAsync(maxAniso, (frac, label) => {
    setLoadingProgress(0.15 + frac * 0.53, `Building ${label}…`);
  });

  setLoadingProgress(0.76, 'Constructing Genova 1,500m course…');
  await new Promise((resolve) => setTimeout(resolve, 0));

  world = buildWorldScene(renderer, textures, settings.theme);
  worldCam = new THREE.PerspectiveCamera(70, window.innerWidth / Math.max(1, window.innerHeight), 0.14, 560);

  setLoadingProgress(0.86, 'Rigging cockpit, post-processing & audio…');
  bikeRig = createBikeRig(textures, world.initialEnv);
  effectivePreset = settings.preset === 'auto' ? detectAutoTier(renderer) : settings.preset;
  postFX = createPostFX(renderer, canvas.width, canvas.height, QUALITY_TIERS[effectivePreset].samples);
  particles = createParticles(world.scene, 260);
  audio = createAudioEngine();
  audio.setSfxEnabled(settings.sfx);
  audio.setMusicEnabled(settings.music);

  setLoadingProgress(0.94, 'Compiling shaders & applying presets…');
  applyGraphicsConfig(true);
  syncSettingsUI();
  resetRun(false);
  renderLeaderboard(null);

  booted = true;
  world.updateSunFollow(new THREE.Vector3(0, 216, 0));
  try { renderer.compile(world.scene, worldCam); } catch (e) {}
  renderFrame(0, 0);

  setLoadingProgress(1.0, 'Porto 27 ready!');
  elLoading.classList.add('fade-out');
  setTimeout(() => { elLoading.hidden = true; }, 320);

  lastNow = performance.now();
  requestAnimationFrame(animate);
}

// =========================================================================
// DEV-ONLY TEST HARNESS (tree-shaken completely from production bundles)
// =========================================================================
if (import.meta.env.DEV) {
  window.__GENOVA_DEV__ = {
    getState: () => ({
      mode: state.mode,
      paused: state.paused,
      pauseReason: state.pauseReason,
      difficulty: settings.difficulty,
      s: state.s,
      d: state.d,
      h: state.h,
      groundH: state.groundH,
      grounded: state.grounded,
      speed: state.speed,
      latVel: state.latVel,
      vertVel: state.vertVel,
      steer: state.steer,
      bank: state.bank,
      forkComp: state.forkComp,
      forkVel: state.forkVel,
      landingPitch: state.landingPitch,
      wallGrind: state.wallGrind,
      wallSide: state.wallSide,
      boostTimer: state.boostTimer,
      boostMaxSpeed: state.boostMaxSpeed,
      time: state.time,
      zoneId: state.zoneId,
      topSpeedKmh: state.topSpeedKmh,
      jumpBufferTimer: state.jumpBufferTimer,
      jumpedSinceGround: state.jumpedSinceGround,
      riddenDistance: state.riddenDistance,
      sectorsVisited: Array.from(state.sectorsVisited),
      isCompetitive: state.isCompetitive,
      effectivePreset,
      resScale,
      appliedDpr,
      avgFrameMs,
      shadowMapEnabled: renderer ? renderer.shadowMap.enabled : false,
      shadowSize: world ? world.sunLight.shadow.mapSize.x : 0,
      motionBlurEffective: getEffectiveMotionBlur(),
      audio: audio ? audio.getStatus() : null,
      contextLost,
      ramps: ramps.map((r) => ({ s: r.s, len: r.len, height: r.height, d: r.d, width: r.width, launched: r.launched, timedPop: r.timedPop }))
    }),
    getConfig: () => ({
      START_S,
      RACE_DISTANCE,
      FINISH_S,
      FIXED_DT,
      JUMP_VEL: getDiff().jumpVel,
      GRAVITY_UP,
      GRAVITY_DOWN,
      JUMP_BUFFER_TIME: getDiff().jumpBuffer,
      COYOTE_TIME: getDiff().coyote,
      difficulty: getDiff(),
      ramps: ramps.map((r) => ({ s: r.s, len: r.len, height: r.height, d: r.d, width: r.width })),
      obstacles: obstacles.map((o) => ({ s: o.s, d: o.d, radius: o.radius }))
    }),
    warp: (sMeters, dMeters = 0, speed = 15.5) => {
      state.isCompetitive = false;
      state.mode = 'racing';
      state.paused = false;
      state.s = clamp(Number(sMeters) || 0, START_S, FINISH_S - 1);
      state.d = Number(dMeters) || 0;
      state.h = 0;
      state.groundH = 0;
      state.grounded = true;
      state.speed = Number(speed) || 15.5;
      state.latVel = 0;
      state.vertVel = 0;
      state.steer = 0;
      state.bank = 0;
      state.boostTimer = 0;
      state.boostMaxSpeed = getDiff().maxSpeed;
      state.time = 0;
      state.wallGrind = 0;
      state.wallSide = 0;
      state.wallHitCooldown = 0;
      state.forkComp = 0;
      state.forkVel = 0;
      state.landingPitch = 0;
      state.jumpBufferTimer = 0;
      state.coyoteTimer = 0;
      state.jumpedSinceGround = false;
      state.wipeoutRoll = 0;
      state.wipeoutDrop = 0;
      state.damage = 0;
      state.desat = 0;
      accumulator = 0;
      for (const r of ramps) {
        r.launched = false;
        r.onRamp = false;
        r.timedPop = false;
      }
      for (const ob of obstacles) ob.hit = false;
      const pt = sampleTrack(state.s);
      state.zoneId = pt.zoneId;
      elZone.textContent = ZONES[pt.zoneId].name;
      elZoneShort.textContent = ZONES[pt.zoneId].short;
      elModal.classList.remove('visible');
      elLaunchBar.style.display = 'none';
      snapshotPose();
      syncHudControlsState();
      syncTouchControlsVisibility();
      return { s: state.s, d: state.d, zone: ZONES[pt.zoneId].name };
    },
    setVirtualTime: (enabled) => {
      virtualTimeMode = Boolean(enabled);
      lastNow = performance.now();
    },
    stepFrames: (count, frameDt, doRender = true) => {
      for (let i = 0; i < count; i++) advanceSimulation(frameDt, doRender);
    },
    setKeys: (partial) => {
      Object.assign(kbKeys, partial);
      syncKeysFromSources();
    },
    triggerJump: () => requestJump(),
    setSettings: (partial) => {
      Object.assign(settings, partial);
      if (partial.difficulty && DIFF_ORDER.includes(partial.difficulty)) {
        if (state.boostTimer <= 0) state.boostMaxSpeed = getDiff().maxSpeed;
        loadPB();
        renderPB();
        renderLeaderboard(null);
      }
      if (partial.preset) {
        applyPresetSetting(partial.preset);
        if (partial.shadows !== undefined) settings.shadows = partial.shadows;
        if (partial.motionBlur !== undefined) settings.motionBlur = partial.motionBlur;
        if (partial.shadows !== undefined && world && renderer) {
          world.setShadowQuality(getEffectiveShadows(), renderer);
        }
        saveSettings();
      } else if (partial.shadows !== undefined && world && renderer) {
        world.setShadowQuality(getEffectiveShadows(), renderer);
      }
      if (partial.dynamicRes === false && booted) {
        resScale = QUALITY_TIERS[effectivePreset].baseScale;
        applyResolution(true);
      }
      if (partial.theme) applyTheme(partial.theme);
      syncSettingsUI();
    },
    getBikeStats: () => {
      if (!bikeRig) return null;
      let meshes = 0;
      let instancedMeshes = 0;
      let triangles = 0;
      const materials = new Set();
      bikeRig.scene.traverse((obj) => {
        if (!obj.isMesh) return;
        meshes += 1;
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
          else materials.add(obj.material);
        }
        const geo = obj.geometry;
        if (!geo) return;
        const triCount = geo.index
          ? geo.index.count / 3
          : (geo.attributes.position ? geo.attributes.position.count / 3 : 0);
        if (obj.isInstancedMesh) {
          instancedMeshes += 1;
          triangles += triCount * obj.count;
        } else {
          triangles += triCount;
        }
      });
      return {
        meshes,
        instancedMeshes,
        drawCalls: meshes,
        uniqueMaterials: materials.size,
        triangles: Math.round(triangles),
        wheelRot: state.wheelRot,
        forkComp: state.forkComp,
        textures: textures ? Object.keys(textures).length : 0
      };
    },
    setBikeCameraOffset: (x = 0, y = 0, z = 0, lookAtY = -0.35, lookAtZ = -0.57) => {
      if (!bikeRig) return;
      bikeRig.camera.position.set(x, y, z);
      if (x === 0 && y === 0 && z === 0) {
        bikeRig.camera.rotation.set(0, 0, 0);
      } else {
        bikeRig.camera.lookAt(0, lookAtY, lookAtZ);
      }
      bikeRig.camera.updateMatrixWorld();
    }
  };
}

boot();
