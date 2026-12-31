import * as THREE from 'three';

// Deterministic PRNG (Mulberry32)
export function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fast tileable 2D value noise + fBm for procedural heightfields
function makeNoise2D(period = 16, seed = 42) {
  const rand = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const sample = (x, y, p) => {
    const xi = ((Math.floor(x) % p) + p) % p;
    const yi = ((Math.floor(y) % p) + p) % p;
    const x1 = (xi + 1) % p;
    const y1 = (yi + 1) % p;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = grid[(yi % period) * period + (xi % period)];
    const b = grid[(yi % period) * period + (x1 % period)];
    const c = grid[(y1 % period) * period + (xi % period)];
    const d = grid[(y1 % period) * period + (x1 % period)];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };

  return (u, v, octaves = 4, baseFreq = 8) => {
    let sum = 0, amp = 0.5, norm = 0, freq = baseFreq;
    for (let o = 0; o < octaves; o++) {
      sum += amp * sample(u * freq, v * freq, freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / (norm || 1);
  };
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

// Generate a tangent-space normal map CanvasTexture from a Float32Array heightfield [0..1]
function heightToNormalCanvas(height, size, strength = 2.5) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const at = (x, y) => {
    const xx = ((x % size) + size) % size;
    const yy = ((y % size) + size) % size;
    return height[yy * size + xx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel gradient for rich crisp micro-relief
      const tl = at(x - 1, y - 1), tc = at(x, y - 1), tr = at(x + 1, y - 1);
      const ml = at(x - 1, y), mr = at(x + 1, y);
      const bl = at(x - 1, y + 1), bc = at(x, y + 1), br = at(x + 1, y + 1);

      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      let nx = -dx * strength;
      let ny = dy * strength; // Canvas Y down vs OpenGL Y up
      let nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function roughToCanvas(rough, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(clamp(rough[i], 0.04, 1.0) * 255);
    const idx = i * 4;
    d[idx] = v; d[idx + 1] = v; d[idx + 2] = v; d[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function wrapTex(canvas, { srgb = false, repeat = true, maxAniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  return c;
}

// =========================================================================
// PROCEDURAL PBR TEXTURE PACK (20+ High-Detail Materials)
// =========================================================================
function createTextureBuilders(maxAniso = 8) {
  const aniso = Math.min(8, maxAniso || 4);
  const builders = [];
  const register = (key, label, fn) => builders.push({ key, label, fn });
  const LABELS = {
    cobble: 'Basalt cobblestone',
    overlookRoad: 'Coastal overlook road',
    launchFloor: 'Launch bay concrete',
    ochrePlaster: 'Genoese ochre plaster',
    stoneWall: 'Medieval stone masonry',
    stairs: 'Scalinata stairs',
    asphalt: 'Festival avenue asphalt',
    crashPad: 'Safety crash pads',
    banner: 'Race banners',
    fence: 'Coastal guard fencing',
    roofTile: 'Terracotta roof tiles',
    wood: 'Scaffolding ramp timber',
    container: 'Porto 27 container',
    grate: 'Drainage grates',
    foliage: 'Mediterranean foliage',
    shutter: 'Louvered shutters',
    jersey: 'Rider jersey weave',
    carbon: 'Carbon weave cockpit',
    tire: 'Downhill tire tread',
    grip: 'Textured lock-on grips',
    glove: 'Armored MTB gloves',
    rotor: 'Drilled disc rotor',
    finish: 'Finish gantry banner',
    telemetryScreen: 'Launch telemetry display',
    bin: 'Course hazard bins'
  };

  // 1. Medieval Basalt Cobblestone Setts (Vicoli & Final Sprint)
  register('cobble', LABELS.cobble || 'cobble', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 11);
    const n2 = makeNoise2D(32, 23);
    const rand = mulberry32(101);

    const rows = 16;
    const rowH = S / rows;
    const rowData = [];
    for (let r = 0; r < rows; r++) {
      const cols = 10 + (r % 2);
      const offset = (r % 2) * 0.48 + (rand() - 0.5) * 0.12;
      const tints = Array.from({ length: cols + 2 }, () => ({
        v: 0.31 + (rand() - 0.5) * 0.13,
        warm: (rand() - 0.45) * 0.055,
        tiltX: (rand() - 0.5) * 0.12,
        tiltY: (rand() - 0.5) * 0.12
      }));
      rowData.push({ cols, offset, tints });
    }

    for (let y = 0; y < S; y++) {
      const uY = y / S;
      const rf = y / rowH;
      const rIdx = Math.floor(rf) % rows;
      const ry = rf - Math.floor(rf);
      const rd = rowData[rIdx];
      const colW = S / rd.cols;

      for (let x = 0; x < S; x++) {
        const uX = x / S;
        const micro = n1(uX, uY, 4, 8);
        const fine = n2(uX, uY, 3, 24);
        const dampPatch = n1(uX, uY, 3, 4);

        const cf = (x / colW) + rd.offset + (micro - 0.5) * 0.08;
        const cIdx = ((Math.floor(cf) % rd.cols) + rd.cols) % rd.cols;
        const cx = cf - Math.floor(cf);
        const st = rd.tints[cIdx];

        const edgeX = Math.min(cx, 1 - cx);
        const edgeY = Math.min(ry, 1 - ry);
        const gap = Math.min(edgeX * 1.15, edgeY);
        const stoneMask = clamp((gap - 0.055) / 0.11, 0, 1);
        const dome = Math.sqrt(stoneMask);

        const height = dome * (0.72 + micro * 0.16 + fine * 0.12 + (cx - 0.5) * st.tiltX + (ry - 0.5) * st.tiltY);
        const i = y * S + x;
        h[i] = height;

        // Subtle tire-wear & damp specular shine in valleys/centerline
        const centerLine = Math.exp(-Math.pow((uX - 0.5) * 4.5, 2));
        const damp = clamp((dampPatch - 0.52) * 3.0, 0, 1) * (0.35 + centerLine * 0.65);

        const base = stoneMask > 0.05
          ? st.v * (0.86 + micro * 0.24) + fine * 0.05
          : 0.13 + fine * 0.06; // dark mortar sand

        // Slight green moss hint in deep mortar
        const moss = stoneMask < 0.15 ? clamp((n1(uX, uY, 2, 16) - 0.62) * 3.0, 0, 0.35) : 0;
        const darkFactor = 1.0 - damp * 0.28;

        const rC = clamp((base + st.warm * stoneMask) * darkFactor, 0, 1);
        const gC = clamp((base + st.warm * 0.45 * stoneMask + moss * 0.12) * darkFactor, 0, 1);
        const bC = clamp((base - st.warm * 0.3 * stoneMask) * darkFactor, 0, 1);

        const idx = i * 4;
        img.data[idx] = Math.round(rC * 255);
        img.data[idx + 1] = Math.round(gC * 255);
        img.data[idx + 2] = Math.round(bC * 255);
        img.data[idx + 3] = 255;

        // Glossy worn cobble crowns vs rough mortar
        const stoneRough = lerp(0.88, 0.36 + (1 - centerLine) * 0.14, stoneMask);
        rgh[i] = clamp(stoneRough - damp * 0.28, 0.14, 0.96);
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.8), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 2. Overlook Sun-Bleached Ligurian Concrete Paving (Zone 1)
  register('overlookRoad', LABELS.overlookRoad || 'overlookRoad', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 37);
    const n2 = makeNoise2D(32, 71);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      const seamY = (y % 128) < 3;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m1 = n1(u, v, 4, 8);
        const m2 = n2(u, v, 3, 32);
        const i = y * S + x;

        const isCurb = x < 24 || x > S - 24;
        const curbAlt = ((Math.floor(y / 32)) % 2) === 0;
        const isEdgeDirt = Math.exp(-Math.min(u, 1 - u) * 14);
        const tireWear = (Math.exp(-Math.pow((u - 0.38) * 11, 2)) + Math.exp(-Math.pow((u - 0.62) * 11, 2))) * 0.14;

        let rC, gC, bC, ht, rg;
        if (isCurb) {
          const paint = curbAlt ? 0.80 : 0.16;
          const chip = (m2 - 0.5) * 0.12;
          rC = clamp(paint + chip - isEdgeDirt * 0.08, 0.08, 0.9);
          gC = clamp(paint + chip - isEdgeDirt * 0.09, 0.08, 0.89);
          bC = clamp(paint + chip - isEdgeDirt * 0.10, 0.08, 0.87);
          ht = 0.88 + m2 * 0.1;
          rg = 0.72 + m1 * 0.18;
        } else {
          // Warm sun-baked Italian sandstone/concrete
          const base = 0.62 + (m1 - 0.5) * 0.12 + (m2 - 0.5) * 0.08 - tireWear - isEdgeDirt * 0.22;
          const crack = seamY ? -0.22 : 0;
          rC = clamp(base + 0.08 + crack, 0.15, 0.88);
          gC = clamp(base + 0.02 + crack, 0.14, 0.84);
          bC = clamp(base - 0.09 + crack, 0.12, 0.76);
          ht = seamY ? 0.12 : (0.5 + m1 * 0.24 + m2 * 0.26);
          rg = seamY ? 0.96 : clamp(0.68 + (m2 - 0.5) * 0.24 - tireWear * 0.8, 0.45, 0.92);
        }

        const idx = i * 4;
        img.data[idx] = Math.round(rC * 255);
        img.data[idx + 1] = Math.round(gC * 255);
        img.data[idx + 2] = Math.round(bC * 255);
        img.data[idx + 3] = 255;
        h[i] = ht;
        rgh[i] = rg;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle weathered centerline dashed racing paint
    ctx.fillStyle = 'rgba(235, 232, 224, 0.26)';
    ctx.fillRect(S * 0.491, 24, S * 0.018, 150);
    ctx.fillRect(S * 0.491, 280, S * 0.018, 150);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.2), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 3. Dark Grit Launch Container Floor with GENOVA Stencil
  register('launchFloor', LABELS.launchFloor || 'launchFloor', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const n = makeNoise2D(16, 53);

    ctx.fillStyle = '#23262c';
    ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const g = n(x / S, y / S, 4, 16);
        const tread = ((x % 16 < 6) && (y % 16 < 3)) ? 0.14 : 0;
        const i = y * S + x;
        h[i] = 0.4 + g * 0.3 + tread;
        rgh[i] = clamp(0.62 + (g - 0.5) * 0.25 - tread * 0.5, 0.32, 0.92);
      }
    }
    // Subtle dark metal diamond speckles
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 0; y < S; y += 16) {
      for (let x = 0; x < S; x += 16) {
        ctx.fillRect(x + ((y / 16) % 2) * 8, y, 5, 2);
      }
    }
    // Yellow safety stripes
    ctx.fillStyle = '#d4a31e';
    ctx.fillRect(0, 0, 18, S);
    ctx.fillRect(S - 18, 0, 18, S);

    // Subtle harbor skyline silhouette + GENOVA stencil
    ctx.save();
    ctx.translate(S / 2, S * 0.55);
    ctx.fillStyle = 'rgba(235,238,242,0.82)';
    const towers = [[-130,28,22],[-102,42,18],[-80,22,26],[-46,56,16],[-20,30,24],[12,48,18],[40,26,28],[76,62,14],[98,32,24],[126,24,18]];
    towers.forEach(([tx, th, tw]) => {
      ctx.fillRect(tx, -38 - th, tw, th);
    });
    ctx.font = '900 84px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GENOVA', 0, 8);
    ctx.font = '800 22px ui-monospace, monospace';
    ctx.fillStyle = '#dfb329';
    ctx.fillText('PORTO 27  •  URBAN DOWNHILL', 0, 62);
    ctx.restore();

    // Scuff dirt wear across stencil
    const rand = mulberry32(411);
    for (let k = 0; k < 220; k++) {
      ctx.fillStyle = `rgba(28,30,35,${0.08 + rand() * 0.14})`;
      ctx.fillRect(rand() * S, rand() * S, 4 + rand() * 24, 1 + rand() * 4);
    }

    return {
      map: wrapTex(c, { srgb: true, repeat: false, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.0), { repeat: false, maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { repeat: false, maxAniso: aniso })
    };
  });

  // 4. Weathered Genoese Ochre Plaster Stucco Wall (with peeling brick & rain streaks)
  register('ochrePlaster', LABELS.ochrePlaster || 'ochrePlaster', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 89);
    const n2 = makeNoise2D(32, 131);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      const plinth = v > 0.84;
      const grimeTop = Math.exp(-v * 11) * 0.24;
      const grimeBot = Math.exp(-(1 - v) * 9) * 0.34;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m1 = n1(u, v, 4, 8);
        const m2 = n2(u, v, 4, 16);
        const streak = n1(u * 2.5, v * 0.15, 2, 16);
        const i = y * S + x;

        let rC, gC, bC, ht, rg;
        if (plinth) {
          // Travertine/stone lower wall skirt
          const block = (Math.floor(x / 64) + Math.floor(y / 28)) % 2;
          const seam = (x % 64 < 3) || (y % 28 < 2);
          const lum = (seam ? 0.24 : 0.42 + block * 0.04) + (m2 - 0.5) * 0.11 - grimeBot * 0.28;
          rC = clamp(lum * 1.04, 0.12, 0.72);
          gC = clamp(lum * 0.99, 0.12, 0.68);
          bC = clamp(lum * 0.91, 0.11, 0.62);
          ht = seam ? 0.15 : 0.78 + m2 * 0.16;
          rg = seam ? 0.95 : 0.84;
        } else {
          // Authentic weathered Ligurian ochre/terracotta limewash stucco (zero flat sticker decals!)
          const wetStreak = clamp((streak - 0.44) * 0.38, 0, 0.16) * (1 - v);
          const limePatch = (n1(u, v, 3, 5) - 0.5) * 0.12;
          const crack = Math.abs(n2(u * 1.4, v * 0.8, 3, 12) - 0.5) < 0.012 ? -0.10 : 0;
          const shade = limePatch + (m1 - 0.5) * 0.13 + (m2 - 0.5) * 0.09 - grimeTop - grimeBot - wetStreak + crack;
          rC = clamp(0.75 + shade, 0.25, 0.90);
          gC = clamp(0.56 + shade * 0.85, 0.20, 0.72);
          bC = clamp(0.32 + shade * 0.62, 0.12, 0.48);
          ht = clamp(0.58 + m1 * 0.22 + m2 * 0.20 + crack * 2.0, 0, 1);
          rg = clamp(0.86 + (m2 - 0.5) * 0.14 + wetStreak * 0.1, 0.72, 0.97);
        }

        const idx = i * 4;
        img.data[idx] = Math.round(rC * 255);
        img.data[idx + 1] = Math.round(gC * 255);
        img.data[idx + 2] = Math.round(bC * 255);
        img.data[idx + 3] = 255;
        h[i] = ht;
        rgh[i] = rg;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.8), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 5. Ancient Medieval Ashlar Stone Masonry (Vicoli Corridor)
  register('stoneWall', LABELS.stoneWall || 'stoneWall', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 173);
    const n2 = makeNoise2D(32, 199);
    const rand = mulberry32(505);

    const rows = 12;
    const rBounds = [];
    const blocks = [];
    for (let r = 0; r < rows; r++) {
      let x = 0;
      const rowB = [];
      while (x < S) {
        const w = Math.min(S - x, 42 + Math.floor(rand() * 58));
        rowB.push({
          x0: x, x1: x + w,
          lum: 0.34 + (rand() - 0.5) * 0.19,
          warm: (rand() - 0.38) * 0.08
        });
        x += w;
      }
      rBounds.push(rowB);
      blocks.push(r * (S / rows));
    }

    for (let y = 0; y < S; y++) {
      const v = y / S;
      const rIdx = Math.min(rows - 1, Math.floor((y / S) * rows));
      const ry = ((y / S) * rows) - rIdx;
      const rowB = rBounds[rIdx];
      const damp = Math.exp(-(1 - v) * 6.5) * 0.35;

      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m1 = n1(u, v, 4, 8);
        const m2 = n2(u, v, 4, 24);
        let blk = rowB[0];
        for (let k = 0; k < rowB.length; k++) {
          if (x >= rowB[k].x0 && x < rowB[k].x1) { blk = rowB[k]; break; }
        }
        const bx = (x - blk.x0) / Math.max(1, blk.x1 - blk.x0);
        const distEdge = Math.min(bx * (blk.x1 - blk.x0) / 48, (1 - bx) * (blk.x1 - blk.x0) / 48, ry, 1 - ry);
        const stone = clamp((distEdge - 0.045) / 0.09, 0, 1);

        const i = y * S + x;
        h[i] = stone * (0.65 + m1 * 0.22 + m2 * 0.16);
        const lum = stone > 0.05 ? blk.lum * (0.8 + m1 * 0.35) + (m2 - 0.5) * 0.08 : 0.16 + m2 * 0.05;
        const moss = stone < 0.2 ? clamp((n1(u, v, 2, 16) - 0.55) * 2.5, 0, 0.35) : 0;

        const rC = clamp((lum + blk.warm * stone) * (1 - damp), 0.08, 0.78);
        const gC = clamp((lum + blk.warm * 0.55 * stone + moss * 0.16) * (1 - damp * 0.85), 0.08, 0.75);
        const bC = clamp((lum - blk.warm * 0.35 * stone) * (1 - damp), 0.08, 0.70);

        const idx = i * 4;
        img.data[idx] = Math.round(rC * 255);
        img.data[idx + 1] = Math.round(gC * 255);
        img.data[idx + 2] = Math.round(bC * 255);
        img.data[idx + 3] = 255;
        rgh[i] = stone > 0.05 ? clamp(0.76 + (m2 - 0.5) * 0.22 - damp * 0.25, 0.48, 0.96) : 0.96;
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 4.2), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 6. Worn Limestone Stairs Texture (for actual 3D stair steps!)
  register('stairs', LABELS.stairs || 'stairs', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 223);
    const n2 = makeNoise2D(32, 241);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      const lip = Math.exp(-Math.pow((v - 0.88) * 16, 2)) * 0.14;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m1 = n1(u, v, 4, 8);
        const m2 = n2(u, v, 3, 24);
        const blockSeam = ((x % 128) < 3) ? -0.18 : 0;
        const i = y * S + x;
        const lum = 0.50 + (m1 - 0.5) * 0.12 + (m2 - 0.5) * 0.09 + lip + blockSeam;
        const idx = i * 4;
        img.data[idx] = Math.round(clamp(lum * 1.04, 0.1, 0.9) * 255);
        img.data[idx + 1] = Math.round(clamp(lum * 1.01, 0.1, 0.88) * 255);
        img.data[idx + 2] = Math.round(clamp(lum * 0.95, 0.1, 0.84) * 255);
        img.data[idx + 3] = 255;
        h[i] = clamp(0.55 + m1 * 0.25 + m2 * 0.2 + blockSeam * 2.0, 0, 1);
        rgh[i] = clamp(0.76 - lip * 2.1 + (m2 - 0.5) * 0.18, 0.42, 0.95);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.8), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 7. European Dark Tarmac / Asphalt (Festival Avenue Zone 4)
  register('asphalt', LABELS.asphalt || 'asphalt', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 277);
    const n2 = makeNoise2D(32, 311);
    const rand = mulberry32(317);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m1 = n1(u, v, 4, 8);
        const m2 = n2(u, v, 3, 32);
        const grit = (rand() - 0.5) * 0.10;
        const isGutter = x < 30 || x > S - 30;
        const tireLine = (Math.exp(-Math.pow((u - 0.35) * 9, 2)) + Math.exp(-Math.pow((u - 0.65) * 9, 2))) * 0.08;
        const i = y * S + x;

        let lum = (isGutter ? 0.42 : 0.25) + (m1 - 0.5) * 0.08 + grit * 0.7 - tireLine;
        const idx = i * 4;
        img.data[idx] = Math.round(clamp(lum * 1.0, 0.08, 0.72) * 255);
        img.data[idx + 1] = Math.round(clamp(lum * 1.01, 0.08, 0.72) * 255);
        img.data[idx + 2] = Math.round(clamp(lum * 1.04, 0.08, 0.74) * 255);
        img.data[idx + 3] = 255;

        h[i] = 0.5 + grit * 2.2 + m2 * 0.22;
        rgh[i] = clamp(0.72 - tireLine * 2.4 + (m1 - 0.5) * 0.2, 0.36, 0.94);
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.2), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 8. Quilted Royal-Navy / Off-White Vinyl Crash Pad (with folds & seam normal map!)
  register('crashPad', LABELS.crashPad || 'crashPad', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const n = makeNoise2D(16, 401);
    const cells = 6;
    const sz = S / cells;

    for (let r = 0; r < cells; r++) {
      for (let col = 0; col < cells; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#1c3e7a' : '#d8dce2';
        ctx.fillRect(col * sz, r * sz, sz, sz);
      }
    }

    // Subtle fabric scuff & vertical crease darkening
    const img = ctx.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m = n(u, v, 3, 12);
        const crease = Math.sin(u * Math.PI * 12) * 0.5 + 0.5;
        const seam = Math.abs(Math.sin(u * Math.PI * 3)) < 0.04 ? 0.25 : 1.0;
        const pillow = Math.pow(Math.sin(u * Math.PI * 6), 0.35);
        const i = y * S + x;
        h[i] = clamp((pillow * 0.55 + crease * 0.25 + m * 0.2) * seam, 0, 1);
        rgh[i] = clamp(0.32 + (m - 0.5) * 0.14 + (1 - seam) * 0.4, 0.22, 0.85);

        const grit = 0.90 + m * 0.15 - (1 - v) * 0.06 - v * 0.12;
        const idx = i * 4;
        img.data[idx] = Math.round(clamp((img.data[idx] / 255) * grit * (0.85 + seam * 0.15), 0, 1) * 255);
        img.data[idx + 1] = Math.round(clamp((img.data[idx + 1] / 255) * grit * (0.85 + seam * 0.15), 0, 1) * 255);
        img.data[idx + 2] = Math.round(clamp((img.data[idx + 2] / 255) * grit * (0.85 + seam * 0.15), 0, 1) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle black cinch strap seams
    ctx.fillStyle = 'rgba(20,22,28,0.65)';
    ctx.fillRect(S * 0.325, 0, 10, S);
    ctx.fillRect(S * 0.658, 0, 10, S);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.0), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 9. Festival Crowd Banner Vinyl ("SOLITO • CURVA 9 • GENOVA DH")
  register('banner', LABELS.banner || 'banner', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const n = makeNoise2D(16, 449);

    ctx.fillStyle = '#dad9d2';
    ctx.fillRect(0, 0, S, S);
    // Steel edge trim
    ctx.fillStyle = '#20242b';
    ctx.fillRect(0, 0, S, 26);
    ctx.fillRect(0, S - 36, S, 36);
    // Authentic muted Italian tricolor racing ribbon
    ctx.fillStyle = '#1b6e3f'; ctx.fillRect(0, 26, S / 3, 14);
    ctx.fillStyle = '#e8e8e4'; ctx.fillRect(S / 3, 26, S / 3, 14);
    ctx.fillStyle = '#a92828'; ctx.fillRect((2 * S) / 3, 26, S / 3, 14);

    // Dynamic diagonal swooshes
    ctx.fillStyle = '#1e3a6e';
    ctx.beginPath(); ctx.moveTo(0, 40); ctx.lineTo(75, 40); ctx.lineTo(35, S - 36); ctx.lineTo(0, S - 36); ctx.fill();
    ctx.fillStyle = '#c89e22';
    ctx.beginPath(); ctx.moveTo(S - 75, 40); ctx.lineTo(S, 40); ctx.lineTo(S, S - 36); ctx.lineTo(S - 110, S - 36); ctx.fill();

    // Bold European motorsport typography
    ctx.fillStyle = '#181c22';
    ctx.font = 'italic 900 84px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SOLITO', S * 0.5, S * 0.42);
    ctx.fillStyle = '#a92828';
    ctx.font = '900 40px ui-monospace, monospace';
    ctx.fillText('CURVA 9  •  PORTO 27', S * 0.5, S * 0.69);

    // Fabric drape creases + bottom dust splatter
    const img = ctx.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      const v = y / S;
      const dust = Math.pow(v, 3.0) * 0.25;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const m = n(u, v, 3, 10);
        const wave = Math.sin(u * Math.PI * 10 + m * 2.0) * 0.5 + 0.5;
        h[y * S + x] = wave * 0.65 + m * 0.35;
        const sh = 0.88 + wave * 0.14 - dust;
        const idx = (y * S + x) * 4;
        img.data[idx] = Math.round(clamp((img.data[idx] / 255) * sh, 0, 1) * 255);
        img.data[idx + 1] = Math.round(clamp((img.data[idx + 1] / 255) * sh, 0, 1) * 255);
        img.data[idx + 2] = Math.round(clamp((img.data[idx + 2] / 255) * sh * 0.96, 0, 1) * 255);
      }
    }
    ctx.putImageData(img, 0, 0);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.2), { maxAniso: aniso }),
      roughness: 0.64
    };
  });

  // 10. Galvanized Diamond Chain-Link Fence (alpha cutout)
  register('fence', LABELS.fence || 'fence', () => {
    const S = 256;
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, S, S);
    ctx.lineWidth = 4;
    for (let i = -S; i < S * 2; i += 24) {
      ctx.strokeStyle = 'rgba(176, 184, 194, 0.92)';
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + S, S); ctx.stroke();
      ctx.strokeStyle = 'rgba(220, 226, 234, 0.95)';
      ctx.beginPath(); ctx.moveTo(i, S); ctx.lineTo(i + S, 0); ctx.stroke();
    }
    // Slight wire junction knots
    ctx.fillStyle = '#aeb6c0';
    for (let y = 0; y < S; y += 24) {
      for (let x = 0; x < S; x += 24) {
        ctx.fillRect(x - 1, y - 1, 3, 3);
      }
    }
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso })
    };
  });

  // 11. Terracotta Italian Curved Roof Tiles
  register('roofTile', LABELS.roofTile || 'roofTile', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n = makeNoise2D(16, 613);
    const rand = mulberry32(606);
    const cols = 14, rows = 10;
    const tints = Array.from({ length: cols * rows }, () => (rand() - 0.5) * 0.22);

    for (let y = 0; y < S; y++) {
      const rf = (y / S) * rows;
      const rI = Math.floor(rf) % rows;
      const ry = rf - Math.floor(rf);
      for (let x = 0; x < S; x++) {
        const cf = (x / S) * cols;
        const cI = Math.floor(cf) % cols;
        const cx = cf - Math.floor(cf);
        const barrel = Math.sin(cx * Math.PI);
        const lip = ry > 0.88 ? 0.15 : (0.35 + ry * 0.65);
        const m = n(x / S, y / S, 3, 12);
        const t = tints[rI * cols + cI];

        const i = y * S + x;
        h[i] = barrel * 0.72 * lip + m * 0.12;
        const dark = (ry < 0.12 ? 0.65 : 1.0) * (0.78 + barrel * 0.28);
        const rC = clamp((0.64 + t) * dark, 0.18, 0.85);
        const gC = clamp((0.29 + t * 0.55) * dark, 0.1, 0.45);
        const bC = clamp((0.18 + t * 0.35) * dark, 0.06, 0.32);

        const idx = i * 4;
        img.data[idx] = Math.round(rC * 255);
        img.data[idx + 1] = Math.round(gC * 255);
        img.data[idx + 2] = Math.round(bC * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.8), { maxAniso: aniso })
    };
  });

  // 12. Weathered Timber Scaffolding Wood Planks (Ramps)
  register('wood', LABELS.wood || 'wood', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n1 = makeNoise2D(16, 709);
    const n2 = makeNoise2D(32, 733);
    const rand = mulberry32(808);
    const planks = 8;
    const pTints = Array.from({ length: planks }, () => (rand() - 0.5) * 0.16);

    for (let y = 0; y < S; y++) {
      const pf = (y / S) * planks;
      const pI = Math.floor(pf) % planks;
      const py = pf - Math.floor(pf);
      const gap = py < 0.045 || py > 0.955;
      for (let x = 0; x < S; x++) {
        const grain = n1(x / S * 0.5, y / S * 8, 4, 8);
        const knot = Math.pow(n2(x / S, y / S, 2, 16), 2);
        const i = y * S + x;
        const sh = gap ? -0.3 : pTints[pI] + (grain - 0.5) * 0.18 - knot * 0.08;
        h[i] = gap ? 0.05 : clamp(0.55 + grain * 0.35, 0, 1);

        const idx = i * 4;
        img.data[idx] = Math.round(clamp(0.49 + sh, 0.1, 0.78) * 255);
        img.data[idx + 1] = Math.round(clamp(0.35 + sh * 0.8, 0.08, 0.62) * 255);
        img.data[idx + 2] = Math.round(clamp(0.22 + sh * 0.6, 0.05, 0.44) * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle yellow painted takeoff chevron
    ctx.fillStyle = 'rgba(222, 178, 30, 0.72)';
    ctx.beginPath();
    ctx.moveTo(S * 0.5, 48); ctx.lineTo(S * 0.78, 168); ctx.lineTo(S * 0.64, 168);
    ctx.lineTo(S * 0.5, 108); ctx.lineTo(S * 0.36, 168); ctx.lineTo(S * 0.22, 168);
    ctx.closePath(); ctx.fill();

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.6), { maxAniso: aniso })
    };
  });

  // 13. Corrugated Shipping Container Steel (Launch Gate Tunnel)
  register('container', LABELS.container || 'container', () => {
    const S = 512;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const n = makeNoise2D(16, 821);

    for (let y = 0; y < S; y++) {
      const v = y / S;
      const scuff = Math.exp(-(1 - v) * 8) * 0.14;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const rib = Math.sin(u * Math.PI * 16);
        const ribShape = clamp(rib * 1.4, -1, 1) * 0.5 + 0.5;
        const m = n(u, v, 3, 12);
        const i = y * S + x;
        h[i] = ribShape * 0.8 + m * 0.2;
        const base = 0.13 + ribShape * 0.065 + (m - 0.5) * 0.04 + scuff * 0.35;
        const idx = i * 4;
        img.data[idx] = Math.round(clamp(base, 0.06, 0.4) * 255);
        img.data[idx + 1] = Math.round(clamp(base * 1.04, 0.06, 0.42) * 255);
        img.data[idx + 2] = Math.round(clamp(base * 1.12, 0.07, 0.46) * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Low yellow hazard baseboard stripe
    ctx.fillStyle = '#c99b18';
    ctx.fillRect(0, S - 42, S, 16);

    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.6), { maxAniso: aniso })
    };
  });

  // 14. Cast-Iron Storm Drain Grate (Festival Avenue)
  register('grate', LABELS.grate || 'grate', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#181a1e';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#4e5259';
    ctx.fillRect(0, 0, S, 18); ctx.fillRect(0, S - 18, S, 18);
    ctx.fillRect(0, 0, 18, S); ctx.fillRect(S - 18, 0, 18, S);
    for (let x = 24; x < S - 24; x += 26) {
      ctx.fillRect(x, 18, 12, S - 36);
    }
    ctx.fillRect(0, S * 0.47, S, 16);
    const img = ctx.getImageData(0, 0, S, S);
    for (let i = 0; i < S * S; i++) h[i] = img.data[i * 4] / 255;
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.0), { maxAniso: aniso })
    };
  });

  // 15. Natural Desaturated Mediterranean Pine / Olive Branch Alpha Card
  register('foliage', LABELS.foliage || 'foliage', () => {
    const S = 256;
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const rand = mulberry32(991);
    ctx.clearRect(0, 0, S, S);
    // Woody twig spine
    ctx.strokeStyle = '#3d3024';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(S * 0.5, S * 0.96); ctx.lineTo(S * 0.48, S * 0.14); ctx.stroke();

    const greens = ['#26391f', '#314626', '#3d542d', '#495f36', '#2c4223', '#53683b'];
    for (let i = 0; i < 165; i++) {
      const ang = rand() * Math.PI * 2;
      const rad = Math.pow(rand(), 0.72) * (S * 0.41);
      const px = S * 0.5 + Math.cos(ang) * rad;
      const py = S * 0.48 + Math.sin(ang) * rad;
      const lw = 7 + rand() * 14;
      const lh = 3.5 + rand() * 6;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang + (rand() - 0.5) * 0.9);
      ctx.fillStyle = greens[Math.floor(rand() * greens.length)];
      ctx.beginPath();
      ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return {
      map: wrapTex(c, { srgb: true, repeat: false, maxAniso: aniso })
    };
  });

  // 16. Dark-Green Louvered Genoese Wooden Shutters
  register('shutter', LABELS.shutter || 'shutter', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#223d2e';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#182d22';
    for (let y = 18; y < S - 18; y += 12) {
      ctx.fillRect(18, y, S - 36, 5);
    }
    ctx.strokeStyle = '#315441';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, S - 14, S - 14);
    for (let y = 0; y < S; y++) {
      const slat = (y > 18 && y < S - 18) ? ((y % 12) / 12) : 0.85;
      for (let x = 0; x < S; x++) {
        const frame = x < 18 || x > S - 18 || y < 18 || y > S - 18;
        h[y * S + x] = frame ? 0.95 : slat * 0.72;
      }
    }
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.0), { maxAniso: aniso })
    };
  });

  // 17. Rider Breathable DH Jersey Sleeve + Outer Abrasion Panel + Cuff Stripes (UV v=0 is wrist, v=1 is elbow)
  register('jersey', LABELS.jersey || 'jersey', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const n = makeNoise2D(16, 677);

    // Matte technical off-white fabric base
    ctx.fillStyle = '#d4d8df';
    ctx.fillRect(0, 0, S, S);

    // Subtle dark charcoal abrasion panel along outer forearm (wrapped around u ~ 0.18..0.48)
    ctx.fillStyle = '#252a33';
    ctx.fillRect(S * 0.18, 0, S * 0.30, S * 0.84);
    ctx.fillStyle = '#333a47';
    ctx.fillRect(S * 0.18, 0, S * 0.025, S * 0.84);
    ctx.fillRect(S * 0.455, 0, S * 0.025, S * 0.84);

    // Subtle stitched seams framing the abrasion panel
    ctx.strokeStyle = 'rgba(20, 24, 30, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(S * 0.175, 0); ctx.lineTo(S * 0.175, S * 0.84);
    ctx.moveTo(S * 0.485, 0); ctx.lineTo(S * 0.485, S * 0.84);
    ctx.stroke();
    ctx.setLineDash([]);

    // Horizontal UCI-inspired cuff bands near wrist (flipY=true => canvas y=0.82..0.94 => UV v=0.06..0.18)
    const cuffY = Math.round(S * 0.82);
    const stripes = ['#1b4f9c', '#a82224', '#16191e', '#cfa01e', '#176b37'];
    stripes.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, cuffY + i * 6, S, 6);
    });
    // Dark elastic cuff hem at wrist edge (v=0..0.06)
    ctx.fillStyle = '#1b1f26';
    ctx.fillRect(0, Math.round(S * 0.94), S, S);

    const img = ctx.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / S, v = y / S;
        const m = n(u, v, 3, 12);
        const micro = ((x % 4 === 0) ? 0.045 : 0) + ((y % 4 === 0) ? 0.045 : 0);
        const ripstop = ((x % 16 === 0) || (y % 16 === 0)) ? 0.06 : 0;
        const fold = Math.sin(v * Math.PI * 5 + m * 2.2) * 0.065 + Math.cos(u * Math.PI * 4 + v * 6.0) * 0.025;
        const cuffRib = (y >= Math.round(S * 0.94)) ? Math.sin(x * 0.8) * 0.14 : 0;
        const i = y * S + x;
        h[i] = clamp(0.5 + micro + ripstop + fold * 2.4 + cuffRib, 0, 1);
        rgh[i] = clamp(0.86 + (m - 0.5) * 0.10 + (y >= cuffY ? 0.04 : 0), 0.78, 0.98);
        const shade = clamp(0.94 + fold - (1 - m) * 0.09 + (ripstop ? -0.04 : 0), 0.72, 1.04);
        const idx = i * 4;
        img.data[idx] = Math.round(clamp(img.data[idx] * shade, 0, 255));
        img.data[idx + 1] = Math.round(clamp(img.data[idx + 1] * shade, 0, 255));
        img.data[idx + 2] = Math.round(clamp(img.data[idx + 2] * shade, 0, 255));
      }
    }
    ctx.putImageData(img, 0, 0);
    const map = wrapTex(c, { srgb: true, repeat: false, maxAniso: aniso });
    const normalMap = wrapTex(heightToNormalCanvas(h, S, 1.9), { repeat: false, maxAniso: aniso });
    const roughnessMap = wrapTex(roughToCanvas(rgh, S), { repeat: false, maxAniso: aniso });
    map.wrapS = THREE.RepeatWrapping;
    normalMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapS = THREE.RepeatWrapping;
    return { map, normalMap, roughnessMap };
  });

  // 18. Diagonal 2x2 Carbon Twill Weave (Handlebars, Spacer, Mudguard)
  register('carbon', LABELS.carbon || 'carbon', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const cell = 8;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const cx = Math.floor(x / cell);
        const cy = Math.floor(y / cell);
        const lx = (x % cell) / cell;
        const ly = (y % cell) / cell;
        const phase = (cx + cy) % 4;
        const isWarp = phase < 2;
        // Directional strand crown shading inside each tow bundle
        const crown = isWarp ? Math.sin(ly * Math.PI) : Math.sin(lx * Math.PI);
        const strand = isWarp
          ? (0.045 * Math.sin(lx * Math.PI * 6))
          : (0.045 * Math.sin(ly * Math.PI * 6));
        const base = isWarp ? 0.145 : 0.088;
        const sh = clamp(base + crown * (isWarp ? 0.068 : 0.042) + strand * 0.25, 0.04, 0.30);
        const i = y * S + x;
        h[i] = clamp((isWarp ? 0.62 : 0.42) + crown * 0.24 + strand, 0, 1);
        rgh[i] = clamp((isWarp ? 0.30 : 0.40) + (1 - crown) * 0.06, 0.26, 0.44);
        const idx = i * 4;
        img.data[idx] = Math.round(sh * 255);
        img.data[idx + 1] = Math.round(sh * 1.04 * 255);
        img.data[idx + 2] = Math.round(sh * 1.10 * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const map = wrapTex(c, { srgb: true, maxAniso: aniso });
    map.repeat.set(5, 2);
    const normalMap = wrapTex(heightToNormalCanvas(h, S, 1.5), { maxAniso: aniso });
    normalMap.repeat.set(5, 2);
    const roughnessMap = wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso });
    roughnessMap.repeat.set(5, 2);
    return { map, normalMap, roughnessMap };
  });

  // 19. Directional Chevron MTB Tire Rubber Tread & Siping
  register('tire', LABELS.tire || 'tire', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const n = makeNoise2D(16, 409);

    ctx.fillStyle = '#17191d';
    ctx.fillRect(0, 0, S, S);

    // Subtle dusty vulcanized directional chevron lugs + siping slits (exact 32px tile pitch)
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = '#23272e';
      // Center ramped chevron pair
      ctx.beginPath();
      ctx.moveTo(S * 0.50, y + 3);
      ctx.lineTo(S * 0.36, y + 13);
      ctx.lineTo(S * 0.36, y + 23);
      ctx.lineTo(S * 0.50, y + 14);
      ctx.lineTo(S * 0.64, y + 23);
      ctx.lineTo(S * 0.64, y + 13);
      ctx.closePath();
      ctx.fill();

      // Side transition blocks
      ctx.fillRect(18, y + 5, 34, 18);
      ctx.fillRect(S - 52, y + 5, 34, 18);
      // Siping grooves
      ctx.fillStyle = '#121417';
      ctx.fillRect(24, y + 13, 22, 2);
      ctx.fillRect(S - 46, y + 13, 22, 2);
    }

    const img = ctx.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / S, v = y / S;
        const m = n(u, v, 3, 16);
        const i = y * S + x;
        const idx = i * 4;
        const lum = img.data[idx] / 255;
        const isLug = lum > 0.12;
        const edgeDist = Math.abs(u - 0.5) * 2; // 0 center, 1 sidewall
        h[i] = clamp((isLug ? 0.85 : 0.20) + (m - 0.5) * 0.10, 0, 1);
        // Sidewall slightly smoother (0.72), dusty tread rougher (0.90)
        rgh[i] = clamp(0.72 + (1 - edgeDist) * 0.16 + (isLug ? 0.04 : -0.02) + (m - 0.5) * 0.06, 0.70, 0.94);
        const dust = (1 - edgeDist * 0.4) * m * 12;
        img.data[idx] = Math.round(clamp(img.data[idx] + dust, 0, 255));
        img.data[idx + 1] = Math.round(clamp(img.data[idx + 1] + dust * 0.96, 0, 255));
        img.data[idx + 2] = Math.round(clamp(img.data[idx + 2] + dust * 0.88, 0, 255));
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.6), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 19b. Ribbed Mushroom + Diamond Micro-Knurl Lock-On MTB Grip Rubber
  register('grip', LABELS.grip || 'grip', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // Half-mushroom ribs along grip length (y), diamond knurl on palm side (u > 0.5)
        const rib = Math.pow(Math.max(0, Math.sin((y / S) * Math.PI * 36)), 0.55);
        const knurlA = Math.sin(((x + y) / S) * Math.PI * 44);
        const knurlB = Math.sin(((x - y) / S) * Math.PI * 44);
        const knurl = (knurlA * knurlB) * 0.5 + 0.5;
        const microMask = (x / S > 0.5) ? 0.55 : 0.25;
        const val = clamp(rib * (1 - microMask) + knurl * microMask, 0, 1);
        const col = lerp(0x18 / 255, 0x2a / 255, val);
        const i = y * S + x;
        h[i] = val;
        rgh[i] = clamp(0.84 + (1 - val) * 0.11, 0.84, 0.95);
        const idx = i * 4;
        img.data[idx] = Math.round(col * 255);
        img.data[idx + 1] = Math.round(col * 1.02 * 255);
        img.data[idx + 2] = Math.round(col * 1.06 * 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 3.2), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 19c. Tactical Armored MTB Glove Textile (Micro-Ripstop + Suede + Stitched Seams)
  register('glove', LABELS.glove || 'glove', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const rgh = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const n = makeNoise2D(16, 911);

    ctx.fillStyle = '#1f242d';
    ctx.fillRect(0, 0, S, S);
    // Subtle reinforcement patches & seam bands
    ctx.fillStyle = '#292f3a';
    ctx.fillRect(0, S * 0.20, S, S * 0.28);
    ctx.strokeStyle = 'rgba(14, 17, 22, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, S * 0.20); ctx.lineTo(S, S * 0.20);
    ctx.moveTo(0, S * 0.48); ctx.lineTo(S, S * 0.48);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(110, 118, 132, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, S * 0.22); ctx.lineTo(S, S * 0.22);
    ctx.moveTo(0, S * 0.46); ctx.lineTo(S, S * 0.46);
    ctx.stroke();
    ctx.setLineDash([]);

    const img = ctx.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const m = n(x / S, y / S, 3, 18);
        const weave = ((x % 4 < 2) ^ (y % 4 < 2)) ? 0.14 : -0.06;
        const seam = (Math.abs(y - S * 0.20) < 3 || Math.abs(y - S * 0.48) < 3) ? -0.25 : 0;
        const i = y * S + x;
        h[i] = clamp(0.5 + weave + seam + (m - 0.5) * 0.18, 0, 1);
        rgh[i] = clamp(0.76 + (y > S * 0.20 && y < S * 0.48 ? 0.12 : 0.04) + (m - 0.5) * 0.08, 0.74, 0.92);
        const shade = clamp(0.95 + weave * 0.35 + (m - 0.5) * 0.12, 0.78, 1.12);
        const idx = i * 4;
        img.data[idx] = Math.round(clamp(img.data[idx] * shade, 0, 255));
        img.data[idx + 1] = Math.round(clamp(img.data[idx + 1] * shade, 0, 255));
        img.data[idx + 2] = Math.round(clamp(img.data[idx + 2] * shade, 0, 255));
      }
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.2), { maxAniso: aniso }),
      roughnessMap: wrapTex(roughToCanvas(rgh, S), { maxAniso: aniso })
    };
  });

  // 19d. 203mm Downhill Drilled Stainless Disc Rotor (alpha cutout)
  register('rotor', LABELS.rotor || 'rotor', () => {
    const S = 256;
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const cx = S * 0.5, cy = S * 0.5;
    ctx.clearRect(0, 0, S, S);

    // Scalloped outer steel braking ring
    ctx.beginPath();
    const teeth = 24;
    for (let i = 0; i <= 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      const r = 116 + Math.sin(a * teeth) * 5;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(cx, cy, 52, cx, cy, 122);
    g.addColorStop(0, '#9fa6b0');
    g.addColorStop(0.5, '#d1d6dd');
    g.addColorStop(0.85, '#b6bdc7');
    g.addColorStop(1, '#dce0e6');
    ctx.fillStyle = g;
    ctx.fill();

    // Concentric brushed machining grooves on braking track
    ctx.strokeStyle = 'rgba(70, 76, 86, 0.22)';
    ctx.lineWidth = 1;
    for (let r = 82; r <= 114; r += 3) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Cut out spider windows + center bore + 6-bolt mount + drilled cooling vents
    ctx.globalCompositeOperation = 'destination-out';
    // 6 inner spider cutout windows
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2 + 0.16;
      const a1 = ((i + 1) / 6) * Math.PI * 2 - 0.16;
      ctx.beginPath();
      ctx.arc(cx, cy, 78, a0, a1);
      ctx.arc(cx, cy, 38, a1, a0, true);
      ctx.closePath();
      ctx.fill();
    }
    // Center axle bore
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();
    // 6 bolt holes
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // Cooling slots / drilled holes around braking track
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 96, cy + Math.sin(a) * 96, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a + 0.13) * 107, cy + Math.sin(a + 0.13) * 107, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Dark anodized inner spider ring painted back over hub region
    ctx.globalCompositeOperation = 'source-atop';
    ctx.beginPath();
    ctx.arc(cx, cy, 76, 0, Math.PI * 2);
    ctx.fillStyle = '#21252d';
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    return {
      map: wrapTex(c, { srgb: true, repeat: false, maxAniso: aniso })
    };
  });

  // 20. Finish Gantry Banner
  register('finish', LABELS.finish || 'finish', () => {
    const S = 512;
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    const sq = 32;
    for (let r = 0; r < S / sq; r++) {
      for (let col = 0; col < S / sq; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#12151a' : '#e6e8ec';
        ctx.fillRect(col * sq, r * sq, sq, sq);
      }
    }
    ctx.fillStyle = 'rgba(14, 18, 26, 0.92)';
    ctx.fillRect(0, S * 0.24, S, S * 0.52);
    ctx.fillStyle = '#e5b822';
    ctx.font = '900 84px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', S / 2, S * 0.45);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '800 28px ui-monospace, monospace';
    ctx.fillText('GENOVA  •  PORTO 27', S / 2, S * 0.66);
    return { map: wrapTex(c, { srgb: true, repeat: false, maxAniso: aniso }) };
  });

  // 21. Launch Bay Diegetic Telemetry Screen
  register('telemetryScreen', LABELS.telemetryScreen || 'telemetryScreen', () => {
    const c = makeCanvas(512);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0d131d';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#e5b822';
    ctx.lineWidth = 8;
    ctx.strokeRect(18, 18, 476, 476);

    ctx.fillStyle = '#e5b822';
    ctx.font = '800 26px ui-monospace, monospace';
    ctx.fillText('RACE TELEMETRY // LIVE', 44, 72);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 68px system-ui, sans-serif';
    ctx.fillText('PORTO 27', 44, 152);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 24px ui-monospace, monospace';
    ctx.fillText('START ELEV :  215 M', 44, 224);
    ctx.fillText('LENGTH     :  1,500 M', 44, 266);
    ctx.fillText('AVG GRADE  :  -14.2 %', 44, 308);
    ctx.fillText('SECTOR 4   :  CURVA 9', 44, 350);

    ctx.fillStyle = '#22c55e';
    ctx.fillRect(44, 398, 424, 58);
    ctx.fillStyle = '#08120c';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GATE OPEN — DROP IN', 256, 437);

    return { map: wrapTex(c, { srgb: true, repeat: false, maxAniso: aniso }) };
  });

  // 22. Red / Orange Ribbed Street Waste Bin Plastic
  register('bin', LABELS.bin || 'bin', () => {
    const S = 256;
    const h = new Float32Array(S * S);
    const c = makeCanvas(S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#b94318';
    ctx.fillRect(0, 0, S, S);
    // Horizontal structural ribs + subtle warning strip
    ctx.fillStyle = '#8f3110';
    for (let y = 32; y < S; y += 36) ctx.fillRect(0, y, S, 8);
    ctx.fillStyle = '#d8d4ca';
    ctx.fillRect(0, 74, S, 22);
    const img = ctx.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) {
      const rib = (y % 36 < 8) ? 0.25 : 0.85;
      for (let x = 0; x < S; x++) h[y * S + x] = rib;
    }
    ctx.putImageData(img, 0, 0);
    return {
      map: wrapTex(c, { srgb: true, maxAniso: aniso }),
      normalMap: wrapTex(heightToNormalCanvas(h, S, 2.0), { maxAniso: aniso })
    };
  });

  // Helper lerp
  function lerp(a, b, t) { return a + (b - a) * t; }

  return builders;
}

export function createPBRTextures(maxAniso = 8) {
  const T = {};
  for (const b of createTextureBuilders(maxAniso)) {
    T[b.key] = b.fn();
  }
  return T;
}

export async function createPBRTexturesAsync(maxAniso = 8, onProgress = null) {
  const builders = createTextureBuilders(maxAniso);
  const T = {};
  const total = builders.length;
  for (let i = 0; i < total; i++) {
    const b = builders[i];
    if (onProgress) onProgress(i / total, b.label);
    T[b.key] = b.fn();
    if (onProgress) onProgress((i + 1) / total, b.label);
    if ((i + 1) % 3 === 0 || i === total - 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  return T;
}

export function markTexturesDirty(T) {
  if (!T) return;
  for (const entry of Object.values(T)) {
    if (!entry || typeof entry !== 'object') continue;
    for (const tex of Object.values(entry)) {
      if (tex && tex.isTexture) tex.needsUpdate = true;
    }
  }
}
