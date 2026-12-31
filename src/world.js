import * as THREE from 'three';
import { trackPts, NUM_SEGS, SEG_LEN, FINISH_S, sampleTrack, obstacles, ramps } from './track.js';
import { mulberry32 } from './textures.js';

export const THEMES = {
  day: {
    id: 'day',
    label: '☀ Noon',
    sunDir: new THREE.Vector3(0.55, 0.72, -0.42).normalize(),
    sunColor: 0xfff3dc,
    sunIntensity: 3.1,
    hemiSky: 0x8fc0ef,
    hemiGround: 0x7b634a,
    hemiIntensity: 1.05,
    fogColor: 0xc2d8ea,
    fogDensity: 0.0029,
    exposure: 1.04,
    skyZenith: new THREE.Color(0x286ec2),
    skyHorizon: new THREE.Color(0xc9dff0),
    seaDeep: new THREE.Color(0x16537e),
    sunGlow: new THREE.Color(0xffe8b8)
  },
  sunset: {
    id: 'sunset',
    label: '🌅 Sunset',
    sunDir: new THREE.Vector3(-0.62, 0.30, -0.72).normalize(),
    sunColor: 0xffa863,
    sunIntensity: 3.2,
    hemiSky: 0x8b6c8c,
    hemiGround: 0x5c4034,
    hemiIntensity: 0.92,
    fogColor: 0xd99272,
    fogDensity: 0.0036,
    exposure: 1.08,
    skyZenith: new THREE.Color(0x23335e),
    skyHorizon: new THREE.Color(0xeb8d5a),
    seaDeep: new THREE.Color(0x1f3654),
    sunGlow: new THREE.Color(0xff9947)
  },
  overcast: {
    id: 'overcast',
    label: '☁ Coastal',
    sunDir: new THREE.Vector3(0.32, 0.85, -0.41).normalize(),
    sunColor: 0xd8e4f0,
    sunIntensity: 2.05,
    hemiSky: 0x9fb2c4,
    hemiGround: 0x52524c,
    hemiIntensity: 1.25,
    fogColor: 0xb1bcc7,
    fogDensity: 0.0041,
    exposure: 1.08,
    skyZenith: new THREE.Color(0x5f7185),
    skyHorizon: new THREE.Color(0xb8c3cd),
    seaDeep: new THREE.Color(0x30495e),
    sunGlow: new THREE.Color(0xdbe7f2)
  }
};

// Lightweight custom geometry accumulator (guaranteed matching position/normal/uv/color, zero merge mismatches)
class GeoAcc {
  constructor(withColor = false) {
    this.pos = [];
    this.norm = [];
    this.uv = [];
    this.col = withColor ? [] : null;
    this.withColor = withColor;
  }

  quad(p0, p1, p2, p3, u0, v0, u1, v1, c0 = null, c1 = c0, c2 = c0, c3 = c0) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
    nx *= inv; ny *= inv; nz *= inv;

    const pushV = (p, u, v, c) => {
      this.pos.push(p[0], p[1], p[2]);
      this.norm.push(nx, ny, nz);
      this.uv.push(u, v);
      if (this.withColor) {
        if (c) this.col.push(c[0], c[1], c[2]);
        else this.col.push(1, 1, 1);
      }
    };

    pushV(p0, u0, v0, c0);
    pushV(p1, u1, v0, c1);
    pushV(p2, u1, v1, c2);
    pushV(p0, u0, v0, c0);
    pushV(p2, u1, v1, c2);
    pushV(p3, u0, v1, c3);
  }

  build() {
    if (this.pos.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.withColor) {
      geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    }
    geo.computeBoundingSphere();
    return geo;
  }
}

// Create atmospheric Mediterranean sky shader material
function makeSkyMaterial(theme) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: theme.sunDir.clone() },
      uZenith: { value: theme.skyZenith.clone() },
      uHorizon: { value: theme.skyHorizon.clone() },
      uSea: { value: theme.seaDeep.clone() },
      uSunGlow: { value: theme.sunGlow.clone() }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSea;
      uniform vec3 uSunGlow;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col;
        if (h >= 0.0) {
          col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52));
          // Soft Mediterranean cumulus clouds
          if (h > 0.04) {
            vec2 cuv = d.xz / (h + 0.22) * 1.45;
            float cl = smoothstep(0.50, 0.78, fbm(cuv + vec2(2.1, -0.7)));
            float fade = smoothstep(0.04, 0.22, h) * (1.0 - smoothstep(0.62, 0.96, h));
            vec3 cLit = mix(uHorizon * 1.08, vec3(1.0, 0.98, 0.95), 0.72);
            col = mix(col, cLit, cl * fade * 0.42);
          }
        } else {
          // Distant Ligurian Sea
          float seaT = clamp(-h * 5.2, 0.0, 1.0);
          col = mix(uHorizon * 0.92, uSea, pow(seaT, 0.55));
          vec3 hd = normalize(vec3(d.x, 0.0, d.z));
          vec3 hs = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
          float glint = pow(max(dot(hd, hs), 0.0), 64.0);
          col += uSunGlow * glint * 0.35 * seaT;
        }
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunGlow * pow(sunDot, 16.0) * 0.38;
        col += vec3(1.0, 0.99, 0.95) * smoothstep(0.9982, 0.9994, sunDot) * 2.2;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

export function buildWorldScene(renderer, T, initialThemeKey = 'day') {
  const scene = new THREE.Scene();
  const theme = THEMES[initialThemeKey];
  scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

  // Sky Dome
  const skyGeo = new THREE.SphereGeometry(420, 32, 20);
  const skyMat = makeSkyMaterial(theme);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // PMREM Environment Generator for genuine PBR sky/sea/terracotta reflections!
  let pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let envRT = null;

  function buildEnvironmentMap(th) {
    const envScene = new THREE.Scene();
    const eSky = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), makeSkyMaterial(th));
    envScene.add(eSky);
    // Add warm terracotta bounce cards below horizon so lower metals look rich & grounded
    const bounce = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshBasicMaterial({ color: th.hemiGround })
    );
    bounce.rotation.x = -Math.PI * 0.5;
    bounce.position.y = -2;
    envScene.add(bounce);

    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.035);
    scene.environment = envRT.texture;
    eSky.geometry.dispose();
    eSky.material.dispose();
    bounce.geometry.dispose();
    bounce.material.dispose();
    return envRT.texture;
  }

  // Lighting Setup
  const hemiLight = new THREE.HemisphereLight(theme.hemiSky, theme.hemiGround, theme.hemiIntensity);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(theme.sunColor, theme.sunIntensity);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 130;
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 28;
  sunLight.shadow.camera.bottom = -28;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Warm interior launch container lights
  const bayLight1 = new THREE.PointLight(0xffdfb0, 14, 18, 1.8);
  const pBay1 = sampleTrack(8);
  bayLight1.position.set(pBay1.x, pBay1.y + 2.8, pBay1.z);
  scene.add(bayLight1);

  const bayLight2 = new THREE.PointLight(0xffe7bf, 12, 16, 1.8);
  const pBay2 = sampleTrack(18);
  bayLight2.position.set(pBay2.x, pBay2.y + 2.8, pBay2.z);
  scene.add(bayLight2);

  // =========================================================================
  // PBR MATERIALS
  // =========================================================================
  const MAT = {
    launchFloor: new THREE.MeshStandardMaterial({
      map: T.launchFloor.map, normalMap: T.launchFloor.normalMap, roughnessMap: T.launchFloor.roughnessMap,
      normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.72, metalness: 0.12
    }),
    overlookRoad: new THREE.MeshStandardMaterial({
      map: T.overlookRoad.map, normalMap: T.overlookRoad.normalMap, roughnessMap: T.overlookRoad.roughnessMap,
      normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.85, metalness: 0.04, vertexColors: true
    }),
    cobble: new THREE.MeshStandardMaterial({
      map: T.cobble.map, normalMap: T.cobble.normalMap, roughnessMap: T.cobble.roughnessMap,
      normalScale: new THREE.Vector2(1.8, 1.8), roughness: 0.65, metalness: 0.08, vertexColors: true
    }),
    asphalt: new THREE.MeshStandardMaterial({
      map: T.asphalt.map, normalMap: T.asphalt.normalMap, roughnessMap: T.asphalt.roughnessMap,
      normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.78, metalness: 0.05, vertexColors: true
    }),
    stairs: new THREE.MeshStandardMaterial({
      map: T.stairs.map, normalMap: T.stairs.normalMap, roughnessMap: T.stairs.roughnessMap,
      normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.78, metalness: 0.04
    }),
    container: new THREE.MeshStandardMaterial({
      map: T.container.map, normalMap: T.container.normalMap,
      normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.54, metalness: 0.58, side: THREE.DoubleSide
    }),
    ochreWall: new THREE.MeshStandardMaterial({
      map: T.ochrePlaster.map, normalMap: T.ochrePlaster.normalMap, roughnessMap: T.ochrePlaster.roughnessMap,
      normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.92, metalness: 0.02, vertexColors: true
    }),
    stoneWall: new THREE.MeshStandardMaterial({
      map: T.stoneWall.map, normalMap: T.stoneWall.normalMap, roughnessMap: T.stoneWall.roughnessMap,
      normalScale: new THREE.Vector2(2.0, 2.0), roughness: 0.88, metalness: 0.03, vertexColors: true
    }),
    crashPad: new THREE.MeshStandardMaterial({
      map: T.crashPad.map, normalMap: T.crashPad.normalMap, roughnessMap: T.crashPad.roughnessMap,
      normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.36, metalness: 0.05
    }),
    banner: new THREE.MeshStandardMaterial({
      map: T.banner.map, normalMap: T.banner.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.65, metalness: 0.04, side: THREE.DoubleSide
    }),
    fence: new THREE.MeshStandardMaterial({
      map: T.fence.map, alphaTest: 0.35, side: THREE.DoubleSide,
      roughness: 0.38, metalness: 0.78
    }),
    roofTile: new THREE.MeshStandardMaterial({
      map: T.roofTile.map, normalMap: T.roofTile.normalMap,
      normalScale: new THREE.Vector2(1.7, 1.7), roughness: 0.82, metalness: 0.03
    }),
    wood: new THREE.MeshStandardMaterial({
      map: T.wood.map, normalMap: T.wood.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.86, metalness: 0.02, side: THREE.DoubleSide
    }),
    grate: new THREE.MeshStandardMaterial({
      map: T.grate.map, normalMap: T.grate.normalMap,
      normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.44, metalness: 0.78
    }),
    foliage: new THREE.MeshStandardMaterial({
      map: T.foliage.map, alphaTest: 0.38, side: THREE.DoubleSide,
      roughness: 0.84, metalness: 0.0
    }),
    shutter: new THREE.MeshStandardMaterial({
      map: T.shutter.map, normalMap: T.shutter.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.72, metalness: 0.05
    }),
    metal: new THREE.MeshStandardMaterial({ color: 0x7b828c, roughness: 0.35, metalness: 0.82 }),
    darkIron: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.42, metalness: 0.85 }),
    windowGlass: new THREE.MeshStandardMaterial({ color: 0x16212b, roughness: 0.12, metalness: 0.55 }),
    stoneTrim: new THREE.MeshStandardMaterial({ color: 0xc2b9a8, roughness: 0.85, metalness: 0.02 }),
    bark: new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.94, metalness: 0.0 }),
    bin: new THREE.MeshStandardMaterial({
      map: T.bin.map, normalMap: T.bin.normalMap, roughness: 0.48, metalness: 0.06
    }),
    finish: new THREE.MeshStandardMaterial({ map: T.finish.map, side: THREE.DoubleSide, roughness: 0.5 }),
    telemetry: new THREE.MeshStandardMaterial({
      map: T.telemetryScreen.map, emissive: 0xffffff, emissiveMap: T.telemetryScreen.map, emissiveIntensity: 0.65,
      roughness: 0.25, metalness: 0.1
    }),
    hillside: new THREE.MeshStandardMaterial({ color: 0x4a5538, roughness: 0.96, metalness: 0.0 }),
    seaPlane: new THREE.MeshStandardMaterial({ color: 0x1a5f8c, roughness: 0.18, metalness: 0.45 })
  };

  // =========================================================================
  // GEOMETRY ACCUMULATORS (Continuous smooth splines — ZERO sawtooth gaps!)
  // =========================================================================
  const acc = {
    launchFloor: new GeoAcc(false),
    overlookRoad: new GeoAcc(true),
    cobble: new GeoAcc(true),
    asphalt: new GeoAcc(true),
    container: new GeoAcc(false),
    ochreWall: new GeoAcc(true),
    stoneWall: new GeoAcc(true),
    fence: new GeoAcc(false),
    banner: new GeoAcc(false),
    hillside: new GeoAcc(false),
    crashPad: new GeoAcc(false),
    straps: new GeoAcc(false),
    metal: new GeoAcc(false),
    stoneTrim: new GeoAcc(false),
    darkIron: new GeoAcc(false),
    roofTile: new GeoAcc(false)
  };

  // Collect transforms for InstancedMeshes
  const matPosts = [];
  const matSteps = [];
  const matWindows = [];
  const matSills = [];
  const matShutters = [];
  const matBalconies = [];
  const matLamps = [];
  const matTrunks = [];
  const matLeaves = [];
  const matVillas = [];
  const matRoofs = [];
  const matGrates = [];
  const matBannerPosts = [];
  const matArches = [];
  const spectatorData = []; // { x, y, z, yaw, colorIdx, phase, heightScale }

  const rand = mulberry32(2026);
  const dummy = new THREE.Object3D();

  function pushMat(arr, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    arr.push(dummy.matrix.clone());
  }

  // Helper: continuous extruded 3D beam following segment a -> b along a wall/edge
  function addEdgeBeam(builder, a, b, side, dInset, yBot, yTop, halfThick, uScale = 0.25) {
    const d0A = side * (a.halfW - dInset - halfThick);
    const d1A = side * (a.halfW - dInset + halfThick);
    const d0B = side * (b.halfW - dInset - halfThick);
    const d1B = side * (b.halfW - dInset + halfThick);

    const aY0 = a.y + a.bank * side * a.halfW + yBot;
    const aY1 = a.y + a.bank * side * a.halfW + yTop;
    const bY0 = b.y + b.bank * side * b.halfW + yBot;
    const bY1 = b.y + b.bank * side * b.halfW + yTop;

    const p00A = [a.x + a.rx * d0A, aY0, a.z + a.rz * d0A];
    const p01A = [a.x + a.rx * d0A, aY1, a.z + a.rz * d0A];
    const p10A = [a.x + a.rx * d1A, aY0, a.z + a.rz * d1A];
    const p11A = [a.x + a.rx * d1A, aY1, a.z + a.rz * d1A];

    const p00B = [b.x + b.rx * d0B, bY0, b.z + b.rz * d0B];
    const p01B = [b.x + b.rx * d0B, bY1, b.z + b.rz * d0B];
    const p10B = [b.x + b.rx * d1B, bY0, b.z + b.rz * d1B];
    const p11B = [b.x + b.rx * d1B, bY1, b.z + b.rz * d1B];

    const u0 = a.s * uScale, u1 = b.s * uScale;
    // Inner face (facing road)
    if (side < 0) {
      builder.quad(p00A, p00B, p01B, p01A, u0, 1, u1, 0);
      builder.quad(p10B, p10A, p11A, p11B, u1, 1, u0, 0);
      builder.quad(p01A, p01B, p11B, p11A, u0, 0, u1, 1);
      builder.quad(p10A, p10B, p00B, p00A, u0, 0, u1, 1);
    } else {
      builder.quad(p00B, p00A, p01A, p01B, u1, 1, u0, 0);
      builder.quad(p10A, p10B, p11B, p11A, u0, 1, u1, 0);
      builder.quad(p11A, p11B, p01B, p01A, u0, 0, u1, 1);
      builder.quad(p00A, p00B, p10B, p10A, u0, 0, u1, 1);
    }
  }

  // Helper: continuous quilted beveled vinyl crash pad following spline cleanly (NO stretched stripes!)
  function addCrashPadSegment(a, b, side) {
    const pA = side < 0
      ? [a.x - a.rx * a.halfW, a.y - a.bank * a.halfW, a.z - a.rz * a.halfW]
      : [a.x + a.rx * a.halfW, a.y + a.bank * a.halfW, a.z + a.rz * a.halfW];
    const pB = side < 0
      ? [b.x - b.rx * b.halfW, b.y - b.bank * b.halfW, b.z - b.rz * b.halfW]
      : [b.x + b.rx * b.halfW, b.y + b.bank * b.halfW, b.z + b.rz * b.halfW];

    const inDir = -side;
    const thickBot = 0.28;
    const thickMid = 0.34;
    const thickTop = 0.22;

    const ptAt = (p, f, h, dist) => [p[0] + f.rx * inDir * dist, p[1] + h, p[2] + f.rz * inDir * dist];

    const a0 = ptAt(pA, a, 0.0, thickBot);
    const a1 = ptAt(pA, a, 0.45, thickMid);
    const a2 = ptAt(pA, a, 0.96, thickTop);
    const a3 = ptAt(pA, a, 1.04, 0.02);

    const b0 = ptAt(pB, b, 0.0, thickBot);
    const b1 = ptAt(pB, b, 0.45, thickMid);
    const b2 = ptAt(pB, b, 0.96, thickTop);
    const b3 = ptAt(pB, b, 1.04, 0.02);

    const u0 = a.s * 0.42, u1 = b.s * 0.42;
    if (side < 0) {
      acc.crashPad.quad(a0, b0, b1, a1, u0, 1.0, u1, 0.52);
      acc.crashPad.quad(a1, b1, b2, a2, u0, 0.52, u1, 0.08);
      acc.crashPad.quad(a2, b2, b3, a3, u0, 0.08, u1, 0.0);
    } else {
      acc.crashPad.quad(b0, a0, a1, b1, u1, 1.0, u0, 0.52);
      acc.crashPad.quad(b1, a1, a2, b2, u1, 0.52, u0, 0.08);
      acc.crashPad.quad(b2, a2, a3, b3, u1, 0.08, u0, 0.0);
    }

    // Black nylon cinch strap every 4m cleanly hugging cushion face
    if (Math.round(a.s) % 4 === 0) {
      const m0 = ptAt(pA, a, 0.0, thickBot + 0.015);
      const m1 = ptAt(pA, a, 0.45, thickMid + 0.015);
      const m2 = ptAt(pA, a, 0.96, thickTop + 0.015);
      const sw = 0.055;
      const shift = (pt) => [pt[0] + a.fx * sw, pt[1], pt[2] + a.fz * sw];
      if (side < 0) {
        acc.straps.quad(m0, shift(m0), shift(m1), m1, 0, 1, 1, 0);
        acc.straps.quad(m1, shift(m1), shift(m2), m2, 0, 1, 1, 0);
      } else {
        acc.straps.quad(shift(m0), m0, m1, shift(m1), 0, 1, 1, 0);
        acc.straps.quad(shift(m1), m1, m2, shift(m2), 0, 1, 1, 0);
      }
    }
  }

  for (let i = 0; i < NUM_SEGS; i++) {
    const a = trackPts[i];
    const b = trackPts[i + 1];
    const pitchDown = -Math.atan(a.slope); // Downhill is -Z -> negative X rotation!

    // Cross-slope banking lift (outer edge raised slightly on turns)
    const aL = [a.x - a.rx * a.halfW, a.y - a.bank * a.halfW, a.z - a.rz * a.halfW];
    const aR = [a.x + a.rx * a.halfW, a.y + a.bank * a.halfW, a.z + a.rz * a.halfW];
    const bL = [b.x - b.rx * b.halfW, b.y - b.bank * b.halfW, b.z - b.rz * b.halfW];
    const bR = [b.x + b.rx * b.halfW, b.y + b.bank * b.halfW, b.z + b.rz * b.halfW];
    const aM = [(aL[0] + aR[0]) * 0.5, a.y, (aL[2] + aR[2]) * 0.5];
    const bM = [(bL[0] + bR[0]) * 0.5, b.y, (bL[2] + bR[2]) * 0.5];

    // Subtle vertex Ambient Occlusion at road-wall creases!
    const cEdge = [0.66, 0.65, 0.64];
    const cMid = [1.0, 1.0, 1.0];
    const v0 = a.s / 4.2, v1 = b.s / 4.2;

    if (a.s < 24) {
      // Fixed UV orientation so GENOVA stencil reads cleanly right-side up & left-to-right!
      acc.launchFloor.quad(aL, aR, bR, bL, 0, a.s / 24, 1, b.s / 24);
    } else if (a.isStairs) {
      // Actual 3D stepped staircase treads & risers!
      const subSteps = 3;
      for (let st = 0; st < subSteps; st++) {
        const t0 = st / subSteps;
        const t1 = (st + 1) / subSteps;
        const ptS = sampleTrack(a.s + SEG_LEN * t0);
        const ptE = sampleTrack(a.s + SEG_LEN * t1);
        const sx = (ptS.x + ptE.x) * 0.5;
        const sy = ptS.y;
        const sz = (ptS.z + ptE.z) * 0.5;
        const stepDepth = SEG_LEN / subSteps + 0.08;
        const stepH = Math.max(0.18, (ptS.y - ptE.y) + 0.14);
        pushMat(matSteps, sx, sy - stepH * 0.5, sz, 0, -ptS.yaw, 0, ptS.halfW * 2.02, stepH, stepDepth);
      }
      // Lower stone sub-bed below stair treads so steps never Z-clip across center!
      const sAL = [aL[0], aL[1] - 0.28, aL[2]], sAR = [aR[0], aR[1] - 0.28, aR[2]];
      const sBL = [bL[0], bL[1] - 0.28, bL[2]], sBR = [bR[0], bR[1] - 0.28, bR[2]];
      acc.stoneWall.quad(sAL, sAR, sBR, sBL, 0, v0, 1, v1, [0.42,0.42,0.42], [0.42,0.42,0.42], [0.42,0.42,0.42], [0.42,0.42,0.42]);
    } else if (a.zoneId === 1) {
      acc.overlookRoad.quad(aL, aM, bM, bL, 0, v0, 0.5, v1, cEdge, cMid, cMid, cEdge);
      acc.overlookRoad.quad(aM, aR, bR, bM, 0.5, v0, 1, v1, cMid, cEdge, cEdge, cMid);
    } else if (a.zoneId === 4) {
      acc.asphalt.quad(aL, aM, bM, bL, 0, v0, 0.5, v1, cEdge, cMid, cMid, cEdge);
      acc.asphalt.quad(aM, aR, bR, bM, 0.5, v0, 1, v1, cMid, cEdge, cEdge, cMid);
      if (i % 9 === 0) {
        pushMat(matGrates, aM[0], aM[1] + 0.015, aM[2], pitchDown, -a.yaw, 0, 0.68, 0.03, 1.05);
      }
    } else {
      acc.cobble.quad(aL, aM, bM, bL, 0, v0, 0.5, v1, cEdge, cMid, cMid, cEdge);
      acc.cobble.quad(aM, aR, bR, bM, 0.5, v0, 1, v1, cMid, cEdge, cEdge, cMid);
    }

    const addWall = (builder, side, hBot, hTop, uScale = 0.2, cBot = [0.66, 0.64, 0.62], cTop = [1, 1, 1]) => {
      const pA = side < 0 ? aL : aR;
      const pB = side < 0 ? bL : bR;
      const pA0 = [pA[0], pA[1] + hBot, pA[2]];
      const pA1 = [pA[0], pA[1] + hTop, pA[2]];
      const pB0 = [pB[0], pB[1] + hBot, pB[2]];
      const pB1 = [pB[0], pB[1] + hTop, pB[2]];
      const u0 = a.s * uScale, u1 = b.s * uScale;
      // flipY=true -> v=0 is bottom (ground), v=1 is top (sky); both walls read left-to-right!
      if (side < 0) builder.quad(pA0, pB0, pB1, pA1, u0, 0, u1, 1, cBot, cBot, cTop, cTop);
      else builder.quad(pB0, pA0, pA1, pB1, u0, 0, u1, 1, cBot, cBot, cTop, cTop);
    };

    // -------------------- ZONE 0: LAUNCH BAY CONTAINER --------------------
    if (a.s < 24) {
      addWall(acc.container, -1, -0.5, 3.35, 0.35);
      addWall(acc.container,  1, -0.5, 3.35, 0.35);
      const rAL = [aL[0], aL[1] + 3.35, aL[2]];
      const rAR = [aR[0], aR[1] + 3.35, aR[2]];
      const rBL = [bL[0], bL[1] + 3.35, bL[2]];
      const rBR = [bR[0], bR[1] + 3.35, bR[2]];
      acc.container.quad(rAL, rBL, rBR, rAR, 0, 0, 1, 1);

      if (i % 2 === 0) {
        pushMat(matPosts, aM[0], aM[1] + 3.2, aM[2], 0, -a.yaw, 0, a.halfW * 2.02, 0.14, 0.14);
      }
      if (i === 11) {
        pushMat(matPosts, aL[0], aL[1] + 1.65, aL[2], 0, -a.yaw, 0, 0.24, 3.5, 0.24);
        pushMat(matPosts, aR[0], aR[1] + 1.65, aR[2], 0, -a.yaw, 0, 0.24, 3.5, 0.24);
        pushMat(matPosts, aM[0], aM[1] + 3.28, aM[2], 0, -a.yaw, 0, a.halfW * 2.08, 0.26, 0.28);
      }
    }

    // -------------------- ZONE 1: TERRACOTTA OVERLOOK --------------------
    else if (a.s < 260) {
      addWall(acc.stoneWall, -1, -2.5, 0.56, 0.28, [0.58, 0.56, 0.55], [0.92, 0.9, 0.86]);
      addWall(acc.fence,     -1, 0.56, 1.88, 0.55);

      // Continuous seamless stone coping cap & steel handrails (ZERO gaps!)
      addEdgeBeam(acc.stoneTrim, a, b, -1, 0.0, 0.52, 0.61, 0.14, 0.35);
      addEdgeBeam(acc.metal,     a, b, -1, 0.0, 1.84, 1.92, 0.042, 0.25);
      addEdgeBeam(acc.metal,     a, b, -1, 0.0, 1.18, 1.24, 0.025, 0.25);
      if (i % 2 === 0) {
        pushMat(matPosts, aL[0], aL[1] + 1.22, aL[2], 0, -a.yaw, 0, 0.075, 1.38, 0.075);
      }

      // Right weathered Genoese ochre building wall + continuous cornice & terracotta eave!
      addWall(acc.ochreWall, 1, -1.5, 5.8, 0.14);
      addEdgeBeam(acc.stoneTrim, a, b, 1, 0.18, 5.58, 5.84, 0.26, 0.25);
      addEdgeBeam(acc.roofTile,  a, b, 1, 0.26, 5.84, 6.22, 0.42, 0.22);

      // 3D Recessed Genoese windows + stone sills + green louvered shutters
      if (i % 4 === 1) {
        const wx = aR[0] - a.rx * 0.05;
        const wy = aR[1] + 3.45;
        const wz = aR[2] - a.rz * 0.05;
        pushMat(matWindows, wx, wy, wz, 0, -a.yaw + Math.PI * 0.5, 0, 1.02, 1.44, 0.10);
        pushMat(matSills, wx - a.rx * 0.06, wy - 0.76, wz - a.rz * 0.06, 0, -a.yaw + Math.PI * 0.5, 0, 1.24, 0.11, 0.22);
        pushMat(matShutters, wx + a.fx * 0.65 - a.rx * 0.05, wy, wz + a.fz * 0.65 - a.rz * 0.05, 0, -a.yaw + Math.PI * 0.5 + 0.14, 0, 0.34, 1.44, 0.06);
        pushMat(matShutters, wx - a.fx * 0.65 - a.rx * 0.05, wy, wz - a.fz * 0.65 - a.rz * 0.05, 0, -a.yaw + Math.PI * 0.5 - 0.14, 0, 0.34, 1.44, 0.06);
      }

      // Smooth Continuous 3D Pillowed Blue/White Checkered Crash Pads!
      if ((a.s >= 24 && a.s <= 50) || Math.abs(a.curv) > 0.009) {
        const side = (a.s >= 24 && a.s <= 50) ? 1 : (a.curv > 0 ? -1 : 1);
        addCrashPadSegment(a, b, side);
      }

      // Overhanging Mediterranean olive/pine trees above right wall (casts dappled shadows!)
      if (i % 7 === 3) {
        const tx = aR[0] + a.rx * 1.4;
        const ty = aR[1] + 2.8;
        const tz = aR[2] + a.rz * 1.4;
        pushMat(matTrunks, tx, ty + 2.2, tz, 0, rand() * 6, 0.35, 0.28, 5.2, 0.28);
        for (let k = 0; k < 5; k++) {
          pushMat(matLeaves,
            tx - a.rx * (1.2 + rand() * 1.8) + (rand() - 0.5) * 1.8,
            ty + 3.6 + rand() * 1.9,
            tz - a.rz * (1.2 + rand() * 1.8) + (rand() - 0.5) * 1.8,
            (rand() - 0.5) * 0.8, rand() * Math.PI, (rand() - 0.5) * 0.8,
            3.2 + rand() * 1.4, 2.8 + rand() * 1.2, 1);
        }
      }

      const hNear = [aL[0], aL[1] - 0.4, aL[2]];
      const hNearB = [bL[0], bL[1] - 0.4, bL[2]];
      const hFar = [aL[0] - a.rx * 65, aL[1] - 32, aL[2] - a.rz * 65];
      const hFarB = [bL[0] - b.rx * 65, bL[1] - 32, bL[2] - b.rz * 65];
      acc.hillside.quad(hFar, hNear, hNearB, hFarB, 0, 0, 1, 1);
    }

    // -------------------- ZONE 2: VICOLI MEDIEVAL STONE ALLEY --------------------
    else if (a.zoneId === 2) {
      const hL = 6.2 + Math.sin(a.s * 0.09) * 1.4;
      const hR = 6.5 + Math.cos(a.s * 0.08) * 1.5;
      addWall(acc.stoneWall, -1, -1.5, hL, 0.24, [0.55, 0.54, 0.54], [0.96, 0.94, 0.9]);
      addWall(acc.stoneWall,  1, -1.5, hR, 0.24, [0.55, 0.54, 0.54], [0.96, 0.94, 0.9]);

      // Continuous crash pads on tight medieval alley outer corners!
      if (Math.abs(a.curv) > 0.011) {
        const side = a.curv > 0 ? -1 : 1;
        addCrashPadSegment(a, b, side);
      }

      if (i % 21 === 8) {
        pushMat(matArches, aM[0], aM[1] + 4.45, aM[2], 0, -a.yaw, 0, a.halfW * 2.15, 1.55, 2.6);
      }

      if (i % 7 === 0) {
        const side = (i % 14 === 0) ? -1 : 1;
        const p = side < 0 ? aL : aR;
        pushMat(matLamps, p[0] - a.rx * side * 0.25, p[1] + 3.25, p[2] - a.rz * side * 0.25, 0, -a.yaw, 0, 0.28, 0.42, 0.28);
      }
      if (i % 6 === 2) {
        const side = (i % 12 === 2) ? -1 : 1;
        const p = side < 0 ? aL : aR;
        const wx = p[0] - a.rx * side * 0.06;
        const wz = p[2] - a.rz * side * 0.06;
        pushMat(matWindows, wx, p[1] + 3.8, wz, 0, -a.yaw + Math.PI * 0.5, 0, 0.95, 1.38, 0.12);
        pushMat(matSills, wx - a.rx * side * 0.06, p[1] + 3.06, wz - a.rz * side * 0.06, 0, -a.yaw + Math.PI * 0.5, 0, 1.12, 0.1, 0.2);
        pushMat(matShutters, wx + a.fx * 0.62, p[1] + 3.8, wz + a.fz * 0.62, 0, -a.yaw + Math.PI * 0.5, 0, 0.3, 1.36, 0.06);
        pushMat(matShutters, wx - a.fx * 0.62, p[1] + 3.8, wz - a.fz * 0.62, 0, -a.yaw + Math.PI * 0.5, 0, 0.3, 1.36, 0.06);
      }

      if (i % 11 === 5) {
        const side = (i % 22 === 5) ? -1 : 1;
        const p = side < 0 ? aL : aR;
        for (let k = 0; k < 4; k++) {
          pushMat(matLeaves,
            p[0] - a.rx * side * (0.4 + rand() * 1.4),
            p[1] + 5.6 + rand() * 1.2,
            p[2] - a.rz * side * (0.4 + rand() * 1.4),
            rand(), rand() * 3, rand(), 3.0, 2.5, 1);
        }
      }
    }

    // -------------------- ZONE 3: SCALINATA STAIRCASE PLUNGE --------------------
    else if (a.zoneId === 3) {
      addWall(acc.stoneWall, -1, -1.8, 1.7, 0.25);
      addWall(acc.ochreWall, -1, 1.7, 6.8, 0.14);
      addWall(acc.stoneWall,  1, -1.8, 1.7, 0.25);
      addWall(acc.ochreWall,  1, 1.7, 6.8, 0.14);
      // Continuous smooth steel handrails solidly mounted on vertical wall brackets/posts!
      addEdgeBeam(acc.metal, a, b, -1, 0.16, 1.02, 1.09, 0.035, 0.25);
      addEdgeBeam(acc.metal, a, b,  1, 0.16, 1.02, 1.09, 0.035, 0.25);
      pushMat(matPosts, aL[0] + a.rx * 0.16, aL[1] + 0.52, aL[2] + a.rz * 0.16, 0, -a.yaw, 0, 0.055, 1.06, 0.055);
      pushMat(matPosts, aR[0] - a.rx * 0.16, aR[1] + 0.52, aR[2] - a.rz * 0.16, 0, -a.yaw, 0, 0.055, 1.06, 0.055);
      if (i % 6 === 0) {
        pushMat(matWindows, aL[0] + a.rx * 0.06, aL[1] + 4.1, aL[2] + a.rz * 0.06, 0, -a.yaw + Math.PI * 0.5, 0, 1.05, 1.4, 0.12);
        pushMat(matShutters, aL[0] + a.rx * 0.08 + a.fx * 0.66, aL[1] + 4.1, aL[2] + a.rz * 0.08 + a.fz * 0.66, 0, -a.yaw + Math.PI * 0.5, 0, 0.32, 1.38, 0.06);
        pushMat(matShutters, aL[0] + a.rx * 0.08 - a.fx * 0.66, aL[1] + 4.1, aL[2] + a.rz * 0.08 - a.fz * 0.66, 0, -a.yaw + Math.PI * 0.5, 0, 0.32, 1.38, 0.06);
        pushMat(matWindows, aR[0] - a.rx * 0.06, aR[1] + 4.1, aR[2] - a.rz * 0.06, 0, -a.yaw + Math.PI * 0.5, 0, 1.05, 1.4, 0.12);
        pushMat(matShutters, aR[0] - a.rx * 0.08 + a.fx * 0.66, aR[1] + 4.1, aR[2] - a.rz * 0.08 + a.fz * 0.66, 0, -a.yaw + Math.PI * 0.5, 0, 0.32, 1.38, 0.06);
        pushMat(matShutters, aR[0] - a.rx * 0.08 - a.fx * 0.66, aR[1] + 4.1, aR[2] - a.rz * 0.08 - a.fz * 0.66, 0, -a.yaw + Math.PI * 0.5, 0, 0.32, 1.38, 0.06);
      }
    }

    // -------------------- ZONE 4: FESTIVAL AVENUE (CURVA 9) --------------------
    else if (a.zoneId === 4) {
      addWall(acc.banner, -1, -0.4, 1.18, 0.25);
      addWall(acc.banner,  1, -0.4, 1.18, 0.25);

      for (const side of [-1, 1]) {
        const p = side < 0 ? aL : aR;
        if (i % 2 === 0) {
          pushMat(matBannerPosts, p[0] + a.rx * side * 0.06, p[1] + 0.62, p[2] + a.rz * side * 0.06, 0, -a.yaw, 0, 0.05, 1.25, 0.05);
        }
        const fD = (a.halfW + 3.2) * side;
        const fDB = (b.halfW + 3.2) * side;
        const fA0 = [a.x + a.rx * fD, a.y - 1.5, a.z + a.rz * fD];
        const fA1 = [a.x + a.rx * fD, a.y + 8.8, a.z + a.rz * fD];
        const fB0 = [b.x + b.rx * fDB, b.y - 1.5, b.z + b.rz * fDB];
        const fB1 = [b.x + b.rx * fDB, b.y + 8.8, b.z + b.rz * fDB];
        if (side < 0) acc.ochreWall.quad(fA0, fB0, fB1, fA1, a.s * 0.11, 0, b.s * 0.11, 1, [0.76,0.74,0.72], [0.76,0.74,0.72], [1,0.98,0.94], [1,0.98,0.94]);
        else acc.ochreWall.quad(fB0, fA0, fA1, fB1, a.s * 0.11, 0, b.s * 0.11, 1, [0.76,0.74,0.72], [0.76,0.74,0.72], [1,0.98,0.94], [1,0.98,0.94]);

        if (i % 5 === 1) {
          pushMat(matWindows, fA0[0] - a.rx * side * 0.08, a.y + 4.4, fA0[2] - a.rz * side * 0.08, 0, -a.yaw + Math.PI * 0.5, 0, 1.15, 1.6, 0.12);
          pushMat(matShutters, fA0[0] - a.rx * side * 0.1 + a.fx * 0.72, a.y + 4.4, fA0[2] - a.rz * side * 0.1 + a.fz * 0.72, 0, -a.yaw + Math.PI * 0.5, 0, 0.34, 1.56, 0.06);
          pushMat(matShutters, fA0[0] - a.rx * side * 0.1 - a.fx * 0.72, a.y + 4.4, fA0[2] - a.rz * side * 0.1 - a.fz * 0.72, 0, -a.yaw + Math.PI * 0.5, 0, 0.34, 1.56, 0.06);
        }

        const count = rand() > 0.2 ? 1 : 2;
        for (let sp = 0; sp < count; sp++) {
          const offsetOut = a.halfW + 0.65 + sp * 0.65 + rand() * 0.4;
          const jitterAlong = (rand() - 0.5) * 1.4;
          spectatorData.push({
            x: a.x + a.rx * offsetOut * side + a.fx * jitterAlong,
            y: a.y + sp * 0.08,
            z: a.z + a.rz * offsetOut * side + a.fz * jitterAlong,
            yaw: -a.yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + (rand() - 0.5) * 0.35,
            colorIdx: Math.floor(rand() * 8),
            phase: rand() * Math.PI * 2,
            heightScale: 0.9 + rand() * 0.18
          });
        }
      }
    }

    // -------------------- ZONE 5: PORTO 27 FINAL SPRINT --------------------
    else {
      addWall(acc.banner, -1, -0.4, 1.16, 0.26);
      addWall(acc.banner,  1, -0.4, 1.16, 0.26);
      addWall(acc.stoneWall, 1, 1.16, 5.2, 0.2);

      if (a.s < 1310 && Math.abs(a.curv) > 0.01) {
        const side = a.curv > 0 ? -1 : 1;
        addCrashPadSegment(a, b, side);
      }

      const hNear = [aL[0], aL[1] - 0.4, aL[2]];
      const hNearB = [bL[0], bL[1] - 0.4, bL[2]];
      const hFar = [aL[0] - a.rx * 65, aL[1] - 26, aL[2] - a.rz * 65];
      const hFarB = [bL[0] - b.rx * 65, bL[1] - 26, bL[2] - b.rz * 65];
      acc.hillside.quad(hFar, hNear, hNearB, hFarB, 0, 0, 1, 1);
    }

    // Scenic distant Mediterranean villas + terracotta roofs + cypresses
    if ((a.zoneId === 1 || a.zoneId === 5) && i % 6 === 2) {
      const distOut = a.halfW + 9 + rand() * 24;
      const dropY = -6.5 - rand() * 14;
      const vx = a.x - a.rx * distOut;
      const vy = a.y + dropY;
      const vz = a.z - a.rz * distOut;
      const bw = 6.5 + rand() * 6;
      const bh = 6.5 + rand() * 7;
      const bd = 6.5 + rand() * 6;
      pushMat(matVillas, vx, vy + bh * 0.5, vz, 0, rand() * 0.5, 0, bw, bh, bd);
      pushMat(matRoofs, vx, vy + bh + 1.15, vz, 0, rand() * 0.5, 0, bw + 0.9, 2.3, bd + 0.9);
      pushMat(matTrunks, vx + 4.5, vy + bh * 0.65, vz - 2.5, 0, 0, 0, 0.35, 8.5, 0.35);
      pushMat(matLeaves, vx + 4.5, vy + bh * 0.95, vz - 2.5, 0, rand() * 3, 0, 2.6, 5.4, 2.6);
    }
  }

  // Finalize static batched meshes with shadows enabled
  const addStatic = (geo, mat, cast = false, receive = true) => {
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    scene.add(mesh);
  };

  addStatic(acc.launchFloor.build(), MAT.launchFloor, false, true);
  addStatic(acc.overlookRoad.build(), MAT.overlookRoad, false, true);
  addStatic(acc.cobble.build(), MAT.cobble, false, true);
  addStatic(acc.asphalt.build(), MAT.asphalt, false, true);
  addStatic(acc.container.build(), MAT.container, true, true);
  addStatic(acc.ochreWall.build(), MAT.ochreWall, true, true);
  addStatic(acc.stoneWall.build(), MAT.stoneWall, true, true);
  addStatic(acc.fence.build(), MAT.fence, true, true);
  addStatic(acc.banner.build(), MAT.banner, true, true);
  addStatic(acc.hillside.build(), MAT.hillside, false, true);
  addStatic(acc.crashPad.build(), MAT.crashPad, true, true);
  addStatic(acc.straps.build(), MAT.darkIron, false, true);
  addStatic(acc.metal.build(), MAT.metal, true, true);
  addStatic(acc.stoneTrim.build(), MAT.stoneTrim, true, true);
  addStatic(acc.darkIron.build(), MAT.darkIron, true, true);
  addStatic(acc.roofTile.build(), MAT.roofTile, true, true);

  // Add diegetic launch telemetry screen mounted inside container left wall
  const scrPt = sampleTrack(10.5);
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.35), MAT.telemetry);
  scrMesh.position.set(scrPt.x - scrPt.rx * (scrPt.halfW - 0.08), scrPt.y + 1.85, scrPt.z - scrPt.rz * (scrPt.halfW - 0.08));
  scrMesh.rotation.y = -scrPt.yaw + Math.PI * 0.5;
  scene.add(scrMesh);

  // Helper to instantiate meshes safely (frustumCulled = false!)
  function addInstanced(geo, mat, mats, cast = true, receive = true) {
    if (!mats.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, mats.length);
    for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = cast;
    im.receiveShadow = receive;
    im.frustumCulled = false;
    scene.add(im);
    return im;
  }

  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.metal, matPosts, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.darkIron, matBannerPosts, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.stairs, matSteps, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.windowGlass, matWindows, false, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.stoneTrim, matSills, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.shutter, matShutters, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.darkIron, matBalconies, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.darkIron, matLamps, true, false);
  addInstanced(new THREE.CylinderGeometry(0.45, 0.72, 1, 6), MAT.bark, matTrunks, true, true);
  addInstanced(new THREE.PlaneGeometry(1, 1), MAT.foliage, matLeaves, true, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({
    map: T.ochrePlaster.map, normalMap: T.ochrePlaster.normalMap, roughness: 0.9
  }), matVillas, false, true);
  addInstanced(new THREE.ConeGeometry(0.75, 1, 4), MAT.roofTile, matRoofs, false, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), MAT.grate, matGrates, false, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({
    map: T.stoneWall.map, normalMap: T.stoneWall.normalMap, roughness: 0.88
  }), matArches, true, true);

  // Distant Ligurian Sea Plane
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), MAT.seaPlane);
  seaMesh.rotation.x = -Math.PI * 0.5;
  seaMesh.position.set(-400, -18, -650);
  scene.add(seaMesh);

  // 3D Wooden Scaffolding Jump Ramps (horizontally varied with centerline & lip cues)
  const rampCenterStripMat = new THREE.MeshStandardMaterial({
    color: 0xe5b822, emissive: 0x5c4600, emissiveIntensity: 0.35, roughness: 0.42, metalness: 0.08
  });
  const rampLipMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f, emissive: 0x705000, emissiveIntensity: 0.42, roughness: 0.35, metalness: 0.1
  });
  for (const r of ramps) {
    const pS = sampleTrack(r.s);
    const pM = sampleTrack(r.s + r.len * 0.5);
    const pE = sampleTrack(r.s + r.len);
    const deckLen = Math.hypot(r.len, r.height + (pS.y - pE.y));
    const pitch = Math.atan2(r.height - (pS.y - pE.y), r.len);
    const cx = pM.x + pM.rx * r.d;
    const cy = (pS.y + pE.y) * 0.5 + pM.bank * r.d + r.height * 0.5;
    const cz = pM.z + pM.rz * r.d;

    const rampGrp = new THREE.Group();
    rampGrp.position.set(cx, cy, cz);
    rampGrp.rotation.y = -pM.yaw;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.14, deckLen), MAT.wood);
    deck.rotation.x = pitch;
    deck.castShadow = true;
    deck.receiveShadow = true;

    // Gold Porto 27 centerline alignment guide strip
    const guideStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.015, deckLen * 0.96), rampCenterStripMat);
    guideStrip.position.set(0, 0.075, 0);
    guideStrip.receiveShadow = true;
    deck.add(guideStrip);

    // High-contrast takeoff lip edge warning stripe (at -Z lip end)
    const lipStripe = new THREE.Mesh(new THREE.BoxGeometry(r.width * 0.98, 0.02, 0.32), rampLipMat);
    lipStripe.position.set(0, 0.077, -deckLen * 0.5 + 0.16);
    deck.add(lipStripe);

    rampGrp.add(deck);

    // Side structural support legs
    for (const sx of [-r.width * 0.44, r.width * 0.44]) {
      const legH = r.height + 0.35;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, legH, 0.18), MAT.wood);
      leg.position.set(sx, -legH * 0.28, -r.len * 0.42);
      leg.castShadow = true;
      rampGrp.add(leg);
    }
    scene.add(rampGrp);
  }

  // 3D European Ribbed Street Waste Bins (Obstacles)
  const binGeo = new THREE.CylinderGeometry(0.32, 0.30, 0.96, 12);
  const lidGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.12, 12);
  for (const ob of obstacles) {
    const g = new THREE.Group();
    g.position.set(ob.x, ob.y + 0.48, ob.z);
    g.rotation.y = -ob.yaw;
    const body = new THREE.Mesh(binGeo, MAT.bin);
    body.castShadow = true; body.receiveShadow = true;
    const lid = new THREE.Mesh(lidGeo, MAT.darkIron);
    lid.position.y = 0.52;
    lid.castShadow = true;
    g.add(body, lid);
    scene.add(g);
  }

  // Towering Steel Truss Finish Gantry ("PORTO 27 FINISH")
  const finPt = sampleTrack(FINISH_S);
  const gantry = new THREE.Group();
  gantry.position.set(finPt.x, finPt.y, finPt.z);
  gantry.rotation.y = -finPt.yaw;
  const gHalf = finPt.halfW + 0.45;
  for (const s of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.2, 0.55), MAT.darkIron);
    tower.position.set(s * gHalf, 3.1, 0);
    tower.castShadow = true;
    gantry.add(tower);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.6), new THREE.MeshStandardMaterial({ color: 0xe5b822, roughness: 0.35 }));
    accent.position.set(s * gHalf, 1.4, 0);
    gantry.add(accent);
  }
  const fBanner = new THREE.Mesh(new THREE.BoxGeometry(gHalf * 2.08, 1.9, 0.25), MAT.finish);
  fBanner.position.set(0, 4.95, 0);
  fBanner.castShadow = true;
  gantry.add(fBanner);
  scene.add(gantry);

  // =========================================================================
  // ANIMATED 3D FESTIVAL SPECTATORS (Instanced Torsos, Heads, Cheering Arms)
  // =========================================================================
  const specPalette = [
    0x8f2d2d, 0x264873, 0x3b4d34, 0x2e3036,
    0x7c5a2c, 0xc7c3ba, 0x5c3648, 0x2b5861
  ];
  const sCount = spectatorData.length;
  let imTorso = null, imHead = null, imArmL = null, imArmR = null;
  if (sCount > 0) {
    imTorso = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.22, 0.55, 4, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.85 }), sCount);
    imHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.145, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xd9a882, roughness: 0.78 }), sCount);
    const armGeo = new THREE.CapsuleGeometry(0.06, 0.42, 3, 6);
    const armMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
    imArmL = new THREE.InstancedMesh(armGeo, armMat, sCount);
    imArmR = new THREE.InstancedMesh(armGeo, armMat, sCount);

    const col = new THREE.Color();
    for (let i = 0; i < sCount; i++) {
      const sp = spectatorData[i];
      col.setHex(specPalette[sp.colorIdx]);
      imTorso.setColorAt(i, col);
      imArmL.setColorAt(i, col);
      imArmR.setColorAt(i, col);
    }
    [imTorso, imHead, imArmL, imArmR].forEach((im) => {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      im.castShadow = true;
      scene.add(im);
    });
  }

  function updateCrowd(time) {
    if (!sCount) return;
    for (let i = 0; i < sCount; i++) {
      const sp = spectatorData[i];
      const wave = Math.sin(time * 6.0 + sp.phase);
      const bounce = Math.max(0, wave) * 0.09;
      const hs = sp.heightScale;

      dummy.position.set(sp.x, sp.y + 0.96 * hs + bounce, sp.z);
      dummy.rotation.set(0, sp.yaw, 0);
      dummy.scale.set(1, hs, 1);
      dummy.updateMatrix();
      imTorso.setMatrixAt(i, dummy.matrix);

      dummy.position.set(sp.x, sp.y + 1.56 * hs + bounce, sp.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      imHead.setMatrixAt(i, dummy.matrix);

      const cosY = Math.cos(sp.yaw), sinY = Math.sin(sp.yaw);
      const raiseL = 2.45 + wave * 0.45;
      const raiseR = 2.35 - Math.sin(time * 5.2 + sp.phase) * 0.45;

      dummy.position.set(sp.x - cosY * 0.28, sp.y + 1.38 * hs + bounce, sp.z + sinY * 0.28);
      dummy.rotation.set(0, sp.yaw, raiseL);
      dummy.updateMatrix();
      imArmL.setMatrixAt(i, dummy.matrix);

      dummy.position.set(sp.x + cosY * 0.28, sp.y + 1.38 * hs + bounce, sp.z - sinY * 0.28);
      dummy.rotation.set(0, sp.yaw, -raiseR);
      dummy.updateMatrix();
      imArmR.setMatrixAt(i, dummy.matrix);
    }
    imTorso.instanceMatrix.needsUpdate = true;
    imHead.instanceMatrix.needsUpdate = true;
    imArmL.instanceMatrix.needsUpdate = true;
    imArmR.instanceMatrix.needsUpdate = true;
  }
  updateCrowd(0);

  // Grid-snapped directional sun follow (keeps 2048 shadow map razor sharp with zero shimmering!)
  function updateSunFollow(eye) {
    const snapX = Math.round(eye.x * 2) * 0.5;
    const snapY = Math.round(eye.y * 2) * 0.5;
    const snapZ = Math.round(eye.z * 2) * 0.5;
    const th = THEMES[currentThemeKey];
    sunLight.target.position.set(snapX, snapY, snapZ);
    sunLight.position.set(
      snapX + th.sunDir.x * 46,
      snapY + th.sunDir.y * 46,
      snapZ + th.sunDir.z * 46
    );
    sunLight.target.updateMatrixWorld();
    skyMesh.position.set(eye.x, eye.y, eye.z);
  }

  let currentThemeKey = initialThemeKey;
  function applyTheme(key) {
    currentThemeKey = key;
    const th = THEMES[key];
    scene.fog.color.setHex(th.fogColor);
    scene.fog.density = th.fogDensity;

    hemiLight.color.setHex(th.hemiSky);
    hemiLight.groundColor.setHex(th.hemiGround);
    hemiLight.intensity = th.hemiIntensity;

    sunLight.color.setHex(th.sunColor);
    sunLight.intensity = th.sunIntensity;

    skyMat.uniforms.uSunDir.value.copy(th.sunDir);
    skyMat.uniforms.uZenith.value.copy(th.skyZenith);
    skyMat.uniforms.uHorizon.value.copy(th.skyHorizon);
    skyMat.uniforms.uSea.value.copy(th.seaDeep);
    skyMat.uniforms.uSunGlow.value.copy(th.sunGlow);

    return buildEnvironmentMap(th);
  }

  let crowdFrame = 0;
  function updateWorld(time, stride = 1) {
    crowdFrame++;
    const step = Math.max(1, stride | 0);
    if (step === 1 || crowdFrame % step === 0) {
      updateCrowd(time);
    }
  }

  function setShadowQuality(level, activeRenderer) {
    if (!activeRenderer) return;
    const prevEnabled = activeRenderer.shadowMap.enabled;
    const prevType = activeRenderer.shadowMap.type;
    const maxTex = activeRenderer.capabilities.maxTextureSize || 2048;

    if (level === 'off') {
      activeRenderer.shadowMap.enabled = false;
      sunLight.castShadow = false;
    } else {
      const sizeMap = { low: 512, medium: 1024, high: 2048 };
      const targetSize = Math.min(sizeMap[level] || 1024, maxTex);
      activeRenderer.shadowMap.enabled = true;
      sunLight.castShadow = true;
      activeRenderer.shadowMap.type = (level === 'low') ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      if (sunLight.shadow.mapSize.x !== targetSize || sunLight.shadow.mapSize.y !== targetSize) {
        sunLight.shadow.mapSize.set(targetSize, targetSize);
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
      }
    }

    if (prevEnabled !== activeRenderer.shadowMap.enabled || prevType !== activeRenderer.shadowMap.type) {
      scene.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => { if (m) m.needsUpdate = true; });
        } else {
          obj.material.needsUpdate = true;
        }
      });
    }
    activeRenderer.shadowMap.needsUpdate = true;
  }

  function onContextRestored(activeRenderer) {
    if (pmrem) pmrem.dispose();
    pmrem = new THREE.PMREMGenerator(activeRenderer || renderer);
    pmrem.compileEquirectangularShader();
    if (envRT) {
      envRT.dispose();
      envRT = null;
    }
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
      sunLight.shadow.map = null;
    }
    const freshEnv = applyTheme(currentThemeKey);
    if (activeRenderer) activeRenderer.shadowMap.needsUpdate = true;
    return freshEnv;
  }

  const initialEnv = buildEnvironmentMap(theme);

  return {
    scene,
    sunLight,
    hemiLight,
    initialEnv,
    applyTheme,
    updateSunFollow,
    updateWorld,
    setShadowQuality,
    onContextRestored
  };
}
