// =========================================================================
// STUDIO PROCEDURAL WEB AUDIO ENGINE
// - MTB Freehub metallic ratchet clicks when coasting at speed
// - Surface-aware cobble / stone-stair rumble
// - Quadratic wind rush + brake skid hiss
// - Zone 4 Festival crowd cheering wash
// - Separate SFX and Music (energetic DnB beat) toggles
// =========================================================================
export function createAudioEngine() {
  let ctx = null;
  let started = false;
  let sfxEnabled = true;
  let musicEnabled = false; // subtle optional racing beat
  let paused = false;

  let windGain, windFilter, rumbleGain, rumbleOsc, brakeGain, crowdGain, crowdFilter;
  let freehubTimer = 0;
  let beatTimer = 0;
  let beatStep = 0;

  function init() {
    if (started) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      started = true;

      const makeNoise = () => {
        const len = ctx.sampleRate * 2;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.start();
        return src;
      };

      // Wind rush
      const wSrc = makeNoise();
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 380;
      windFilter.Q.value = 0.7;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      wSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(ctx.destination);

      // Tire rumble (cobble / stairs)
      rumbleOsc = ctx.createOscillator();
      rumbleOsc.type = 'triangle';
      rumbleOsc.frequency.value = 42;
      rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0;
      rumbleOsc.connect(rumbleGain); rumbleGain.connect(ctx.destination);
      rumbleOsc.start();

      // Brake gravel skid hiss
      const bSrc = makeNoise();
      const bFilter = ctx.createBiquadFilter();
      bFilter.type = 'highpass';
      bFilter.frequency.value = 1800;
      brakeGain = ctx.createGain();
      brakeGain.gain.value = 0;
      bSrc.connect(bFilter); bFilter.connect(brakeGain); brakeGain.connect(ctx.destination);

      // Festival crowd wash
      const cSrc = makeNoise();
      crowdFilter = ctx.createBiquadFilter();
      crowdFilter.type = 'bandpass';
      crowdFilter.frequency.value = 650;
      crowdFilter.Q.value = 1.4;
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0;
      cSrc.connect(crowdFilter); crowdFilter.connect(crowdGain); crowdGain.connect(ctx.destination);
      if (paused) {
        silenceContinuous();
        if (ctx.state === 'running') ctx.suspend().catch(() => {});
      }
    } catch (e) {}
  }

  function clickFreehub(speedNorm) {
    if (!ctx || !sfxEnabled) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1600 + speedNorm * 650, now);
    g.gain.setValueAtTime(0.014 * speedNorm, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.012);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(now); osc.stop(now + 0.014);
  }

  function playBeat(step, intensity) {
    if (!ctx || !musicEnabled) return;
    const now = ctx.currentTime;
    const s = step % 16;
    if (s === 0 || s === 10) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(135, now);
      o.frequency.exponentialRampToValueAtTime(36, now + 0.11);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.13);
    }
    if (s === 4 || s === 12) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(210, now);
      o.frequency.exponentialRampToValueAtTime(90, now + 0.08);
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.1);
    }
    const bass = [55, 55, 65.4, 55, 73.4, 55, 65.4, 82.4];
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(bass[Math.floor(s / 2)], now);
    f.type = 'lowpass'; f.frequency.setValueAtTime(260 + intensity * 420, now);
    g.gain.setValueAtTime(0.025, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    o.connect(f); f.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.12);
  }

  function silenceContinuous() {
    if (!started || !ctx || !windGain) return;
    const now = ctx.currentTime;
    windGain.gain.setTargetAtTime(0, now, 0.03);
    rumbleGain.gain.setTargetAtTime(0, now, 0.03);
    brakeGain.gain.setTargetAtTime(0, now, 0.03);
    crowdGain.gain.setTargetAtTime(0, now, 0.04);
  }

  function update(dt, state, effectivePedal, braking, isStairs, isCobble, isFestival) {
    if (!started || !ctx) return;
    if (typeof effectivePedal === 'object' && effectivePedal !== null) {
      isFestival = isCobble;
      isCobble = isStairs;
      isStairs = braking;
      braking = Boolean(effectivePedal.down);
      effectivePedal = Boolean(effectivePedal.up);
    }
    if (paused || state.paused) {
      silenceContinuous();
      return;
    }
    if (ctx.state === 'suspended' && (sfxEnabled || musicEnabled)) ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const racing = state.mode === 'racing';
    const spdNorm = Math.max(0, Math.min(1, state.speed / 24));
    const grounded = state.grounded !== undefined
      ? Boolean(state.grounded)
      : (state.h - (state.groundH || 0)) < 0.08;

    if (!sfxEnabled || !racing) {
      silenceContinuous();
    } else {
      windGain.gain.setTargetAtTime(spdNorm * spdNorm * 0.16, now, 0.06);
      windFilter.frequency.setTargetAtTime(300 + spdNorm * 1250, now, 0.06);

      const surfGain = grounded ? (isStairs ? 0.11 : (isCobble ? 0.048 : 0.02)) * spdNorm : 0;
      rumbleGain.gain.setTargetAtTime(surfGain, now, 0.04);
      rumbleOsc.frequency.setTargetAtTime(isStairs ? 25 + spdNorm * 38 : (isCobble ? 40 + spdNorm * 40 : 62), now, 0.04);

      brakeGain.gain.setTargetAtTime((braking && grounded && spdNorm > 0.15) ? 0.055 * spdNorm : 0, now, 0.04);
      crowdGain.gain.setTargetAtTime(isFestival ? 0.085 : 0.0, now, 0.25);

      // Authentic MTB Freehub buzz when coasting (not pedaling!)
      if (!effectivePedal && state.speed > 6.5) {
        freehubTimer += dt;
        const clickPeriod = Math.max(0.011, 0.036 - spdNorm * 0.024);
        if (freehubTimer >= clickPeriod) {
          freehubTimer = 0;
          clickFreehub(spdNorm);
        }
      }
    }

    if (musicEnabled && racing) {
      beatTimer += dt;
      if (beatTimer >= 0.095) {
        beatTimer -= 0.095;
        playBeat(beatStep++, spdNorm);
      }
    }
  }

  function setPaused(isPaused) {
    paused = Boolean(isPaused);
    if (!started || !ctx) return;
    if (paused) {
      silenceContinuous();
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    } else if (ctx.state === 'suspended' && (sfxEnabled || musicEnabled)) {
      ctx.resume().catch(() => {});
    }
  }

  function playImpact(type = 'graze') {
    if (!ctx || !sfxEnabled || paused) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type === 'pad' ? 'sine' : 'sawtooth';
    const fStart = type === 'wipeout' ? 110 : (type === 'pad' ? 140 : 185);
    const dur = type === 'wipeout' ? 0.38 : 0.16;
    o.frequency.setValueAtTime(fStart, now);
    o.frequency.exponentialRampToValueAtTime(26, now + dur);
    g.gain.setValueAtTime(type === 'wipeout' ? 0.28 : 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.02);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + dur + 0.03);
  }

  function playLanding(intensity = 0.5) {
    if (!ctx || !sfxEnabled || paused) return;
    const amp = Math.max(0.2, Math.min(1.0, intensity));
    const now = ctx.currentTime;

    // Damped tire & chassis thump
    const o = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(85 + amp * 14, now);
    o.frequency.exponentialRampToValueAtTime(28, now + 0.16);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240 + amp * 180, now);
    g.gain.setValueAtTime(0.18 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    o.connect(lp); lp.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.19);

    // Subtle air-fork compression puff
    const bufLen = Math.floor(ctx.sampleRate * 0.09);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520 + amp * 340, now);
    bp.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.045 * amp, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    nSrc.connect(bp); bp.connect(ng); ng.connect(ctx.destination);
    nSrc.start(now); nSrc.stop(now + 0.09);
  }

  function playJump() {
    if (!ctx || !sfxEnabled || paused) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(210, now);
    o.frequency.exponentialRampToValueAtTime(490, now + 0.14);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.16);
  }

  function playRampBoost(perfect = false) {
    if (!ctx || !sfxEnabled || paused) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(perfect ? 320 : 250, now);
    o.frequency.exponentialRampToValueAtTime(perfect ? 760 : 590, now + 0.18);
    g.gain.setValueAtTime(perfect ? 0.11 : 0.085, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    o.connect(g); g.connect(ctx.destination); o.start(now); o.stop(now + 0.23);

    if (perfect) {
      [659.25, 987.77].forEach((freq, i) => {
        const c = ctx.createOscillator(), cg = ctx.createGain();
        c.type = 'sine';
        c.frequency.setValueAtTime(freq, now + i * 0.065);
        cg.gain.setValueAtTime(0.075, now + i * 0.065);
        cg.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.24);
        c.connect(cg); cg.connect(ctx.destination);
        c.start(now + i * 0.065); c.stop(now + i * 0.065 + 0.25);
      });
    }
  }

  function playWin() {
    if (!ctx || !sfxEnabled || paused) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, now + i * 0.09);
      g.gain.setValueAtTime(0.11, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.36);
      o.connect(g); g.connect(ctx.destination); o.start(now + i * 0.09); o.stop(now + i * 0.09 + 0.38);
    });
  }

  return {
    init,
    update,
    setPaused,
    playImpact,
    playLanding,
    playJump,
    playRampBoost,
    playWin,
    getSfxEnabled: () => sfxEnabled,
    getMusicEnabled: () => musicEnabled,
    getStatus: () => ({
      started,
      ctxState: ctx ? ctx.state : 'uninitialized',
      sfxEnabled,
      musicEnabled,
      paused
    }),
    setSfxEnabled: (v) => { sfxEnabled = Boolean(v); if (!sfxEnabled) silenceContinuous(); return sfxEnabled; },
    setMusicEnabled: (v) => { musicEnabled = Boolean(v); return musicEnabled; },
    toggleSfx: () => { init(); sfxEnabled = !sfxEnabled; if (!sfxEnabled) silenceContinuous(); return sfxEnabled; },
    toggleMusic: () => { init(); musicEnabled = !musicEnabled; return musicEnabled; }
  };
}
