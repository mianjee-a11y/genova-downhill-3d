import * as THREE from 'three';

// =========================================================================
// SEMI-REALISTIC FIRST-PERSON 3D DOWNHILL MTB & RIDER COCKPIT RIG
// Rendered in its own scene with synced PMREM environment & sun lighting
// so it stays tack-sharp, metallic, and never clips through alley walls.
// Static sub-meshes are merged per material to keep mobile draw calls low.
// =========================================================================

// Rounded rectangle shape for beveled CNC aluminum, crowns & levers
function createRoundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cr = Math.min(r, hw, hh);
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

// Smooth tapered/elliptical tube along a 3D spline with circumference UVs (u=around, v=along curve)
function createTaperedTube(curve, tubularSegs, radialSegs, radiusFn, ovalFn = null, upHint = null) {
  const frames = upHint ? null : curve.computeFrenetFrames(tubularSegs, false);
  const positions = [];
  const uvs = [];
  const indices = [];
  const vPt = new THREE.Vector3();
  const tVec = new THREE.Vector3();
  const nVec = new THREE.Vector3();
  const bVec = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, vPt);
    if (upHint) {
      curve.getTangentAt(t, tVec).normalize();
      bVec.copy(upHint).addScaledVector(tVec, -upHint.dot(tVec)).normalize();
      nVec.crossVectors(bVec, tVec).normalize();
    } else {
      nVec.copy(frames.normals[i]);
      bVec.copy(frames.binormals[i]);
    }

    const rBase = radiusFn(t);
    const oval = ovalFn ? ovalFn(t) : { rx: 1, ry: 1 };

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sin = Math.sin(theta);
      const cos = -Math.cos(theta);
      const rx = rBase * oval.rx;
      const ry = rBase * oval.ry;
      positions.push(
        vPt.x + rx * cos * nVec.x + ry * sin * bVec.x,
        vPt.y + rx * cos * nVec.y + ry * sin * bVec.y,
        vPt.z + rx * cos * nVec.z + ry * sin * bVec.z
      );
      uvs.push(u, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Sculpted organic gloved metacarpal hull (arched across knuckles, tapered cleanly into wrist)
function createGlovePalmGeo() {
  const geo = new THREE.BoxGeometry(0.080, 0.022, 0.068, 5, 2, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / 0.040; // -1..1 across hand width
    const nz = z / 0.034; // -1 (knuckles/front) .. +1 (wrist/back)
    // Taper smoothly toward wrist so hand meets neoprene cuff cleanly
    const wristT = THREE.MathUtils.clamp((nz + 0.1) / 1.1, 0, 1);
    x *= THREE.MathUtils.lerp(1.04, 0.70, wristT * wristT);
    // Round outer corners smoothly (elliptical cross-section)
    const cornerDist = Math.sqrt(nx * nx * 0.45 + nz * nz * 0.45);
    const roundDrop = Math.max(0, cornerDist - 0.52) * 0.011;
    // Arch across knuckles & slope downward slightly toward front grip + back wrist
    const archY = (1 - nx * nx * 0.65) * 0.008;
    const slopeY = -nz * 0.004 - Math.pow(Math.max(0, -nz), 2) * 0.008;
    y = y * (y > 0 ? 0.90 : 0.72) + archY + slopeY - roundDrop * Math.sign(y || 1);
    // Soft lateral rounding at sides
    if (Math.abs(y) > 0.004) z *= THREE.MathUtils.lerp(1.0, 0.94, Math.abs(nx));
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Sleek tapered carbon MTB marshguard hugging the tire crown (no boxy plank edge)
function createMarshguardGeo(radius, arcStart, arcEnd, widthBase, segsLen = 12, segsW = 4) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segsLen; i++) {
    const v = i / segsLen; // 0 = rear lip, 1 = front tip
    const ang = THREE.MathUtils.lerp(arcStart, arcEnd, v);
    // Taper cleanly toward both front beak and rounded rear tail
    const rearTaper = THREE.MathUtils.smoothstep(v, 0.0, 0.24);
    const frontTaper = 1.0 - THREE.MathUtils.smoothstep(v, 0.72, 1.0) * 0.42;
    const halfW = widthBase * 0.5 * THREE.MathUtils.lerp(0.62, 1.0, rearTaper) * frontTaper;
    const rCenter = radius + Math.sin(v * Math.PI) * 0.004;
    for (let j = 0; j <= segsW; j++) {
      const u = j / segsW; // 0..1 across width
      const s = u * 2 - 1; // -1..1
      const x = s * halfW;
      // Subtle downward wing curve hugging tire shoulder
      const r = rCenter - s * s * 0.012;
      const y = Math.cos(ang) * r;
      const z = -Math.sin(ang) * r;
      positions.push(x, y, z);
      uvs.push(u * 1.4, v * 2.0);
    }
  }
  const stride = segsW + 1;
  for (let i = 0; i < segsLen; i++) {
    for (let j = 0; j < segsW; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Helper to align a cylinder mesh between two 3D points
function placeBetween(mesh, pA, pB) {
  const dir = new THREE.Vector3().subVectors(pB, pA);
  const len = dir.length();
  mesh.position.copy(pA).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return len;
}

// Merge direct & nested static meshes inside `targetGroup` by material to cut draw calls.
// Skips InstancedMeshes and any object with `userData.dynamic = true` (and its descendants).
function mergeStaticByMaterial(targetGroup) {
  targetGroup.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(targetGroup.matrixWorld).invert();
  const buckets = new Map();
  const toRemove = [];

  function walk(obj) {
    if (obj !== targetGroup && obj.userData && obj.userData.dynamic) return;
    if (obj.isMesh && !obj.isInstancedMesh && obj.geometry && obj.material && !Array.isArray(obj.material)) {
      const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
      const rel = new THREE.Matrix4().multiplyMatrices(invRoot, obj.matrixWorld);
      g.applyMatrix4(rel);
      if (!g.attributes.normal) g.computeVertexNormals();
      const mat = obj.material;
      if (!buckets.has(mat)) buckets.set(mat, []);
      buckets.get(mat).push(g);
      toRemove.push(obj);
      return;
    }
    for (let i = 0; i < obj.children.length; i++) walk(obj.children[i]);
  }
  walk(targetGroup);

  for (const [mat, geos] of buckets.entries()) {
    if (geos.length < 2) {
      geos[0].dispose();
      continue;
    }
    let totalVerts = 0;
    const allHaveUv = geos.every((g) => Boolean(g.attributes.uv));
    for (const g of geos) totalVerts += g.attributes.position.count;

    const posArr = new Float32Array(totalVerts * 3);
    const nrmArr = new Float32Array(totalVerts * 3);
    const uvArr = allHaveUv ? new Float32Array(totalVerts * 2) : null;
    let offset = 0;
    for (const g of geos) {
      const cnt = g.attributes.position.count;
      posArr.set(g.attributes.position.array, offset * 3);
      nrmArr.set(g.attributes.normal.array, offset * 3);
      if (uvArr) uvArr.set(g.attributes.uv.array, offset * 2);
      offset += cnt;
      g.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nrmArr, 3));
    if (uvArr) merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    const mesh = new THREE.Mesh(merged, mat);
    targetGroup.add(mesh);

    // Detach originals that belonged to this merged bucket
    for (const orig of toRemove) {
      if (orig.material === mat && orig.parent) orig.parent.remove(orig);
    }
  }
}

export function createBikeRig(T, initialEnv) {
  const scene = new THREE.Scene();
  scene.environment = initialEnv;

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / Math.max(1, window.innerHeight), 0.04, 10);
  camera.position.set(0, 0, 0);

  // Synced lighting (updated whenever lighting theme switches)
  const hemi = new THREE.HemisphereLight(0x9fc6ef, 0x6b5642, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.75);
  sun.position.set(3, 5, 2.5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x7ca7d6, 0.95);
  rim.position.set(-3, 2, -2);
  scene.add(rim);

  // =========================================================================
  // PBR MATERIALS (tuned for realistic contrast under ACES + PMREM IBL)
  // =========================================================================
  const carbonMat = new THREE.MeshStandardMaterial({
    map: T.carbon.map,
    normalMap: T.carbon.normalMap,
    roughnessMap: T.carbon.roughnessMap || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.36,
    metalness: 0.28
  });
  const fenderMat = carbonMat.clone();
  fenderMat.side = THREE.DoubleSide;

  const stemRedMat = new THREE.MeshStandardMaterial({
    color: 0x9e1f22, roughness: 0.26, metalness: 0.86
  });
  const kashimaMat = new THREE.MeshStandardMaterial({
    color: 0xd2a44c, roughness: 0.18, metalness: 0.90
  });
  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x20242b, roughness: 0.36, metalness: 0.80
  });
  const machinedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xc8ced6, roughness: 0.22, metalness: 0.92
  });
  const anodizedBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1f6fb8, roughness: 0.25, metalness: 0.85
  });
  const anodizedRedCapMat = new THREE.MeshStandardMaterial({
    color: 0xb32626, roughness: 0.26, metalness: 0.84
  });
  const gripRubberMat = new THREE.MeshStandardMaterial({
    map: T.grip ? T.grip.map : null,
    normalMap: T.grip ? T.grip.normalMap : null,
    roughnessMap: T.grip ? T.grip.roughnessMap : null,
    normalScale: new THREE.Vector2(1.3, 1.3),
    color: T.grip ? 0xffffff : 0x191c22,
    roughness: 0.92,
    metalness: 0.03
  });
  const rubberSealMat = new THREE.MeshStandardMaterial({
    color: 0x15181d, roughness: 0.86, metalness: 0.04
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x171b22, roughness: 0.48, metalness: 0.20
  });
  const tireMat = new THREE.MeshStandardMaterial({
    map: T.tire.map,
    normalMap: T.tire.normalMap,
    roughnessMap: T.tire.roughnessMap || null,
    normalScale: new THREE.Vector2(1.45, 1.45),
    color: 0xcbd0d8,
    roughness: 0.86,
    metalness: 0.04
  });
  const lugMat = new THREE.MeshStandardMaterial({
    color: 0x23272e, roughness: 0.84, metalness: 0.03
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x1d2128, roughness: 0.30, metalness: 0.78
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    map: T.rotor ? T.rotor.map : null,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    color: T.rotor ? 0xffffff : 0xc6ccd4,
    roughness: 0.26,
    metalness: 0.88
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: T.jersey.map,
    normalMap: T.jersey.normalMap,
    roughnessMap: T.jersey.roughnessMap || null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.92,
    metalness: 0.0
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    map: T.glove ? T.glove.map : null,
    normalMap: T.glove ? T.glove.normalMap : null,
    roughnessMap: T.glove ? T.glove.roughnessMap : null,
    normalScale: new THREE.Vector2(0.50, 0.50),
    color: T.glove ? 0xc2c7cf : 0x222730,
    roughness: 0.86,
    metalness: 0.04
  });
  const tpuGuardMat = new THREE.MeshStandardMaterial({
    color: 0x14181e, roughness: 0.44, metalness: 0.16
  });
  const suedeMat = new THREE.MeshStandardMaterial({
    color: 0x262930, roughness: 0.94, metalness: 0.0
  });
  const cuffAccentMat = new THREE.MeshStandardMaterial({
    color: 0x9b2424, roughness: 0.65, metalness: 0.05
  });

  // =========================================================================
  // RESPONSIVE COCKPIT FRAMING STATE (full bars, levers, hands & tire peek)
  // =========================================================================
  let baseY = -0.278;
  let baseZ = -0.57;

  const root = new THREE.Group();
  root.position.set(0, baseY, baseZ);
  root.rotation.x = -0.17;
  scene.add(root);

  // Collinear downhill fork rake axis (shared by frame headtube, crowns, stanchions & legs)
  const stanchionTopL = new THREE.Vector3(-0.082, -0.022, -0.026);
  const axleCenter = new THREE.Vector3(0, -0.265, -0.445);
  const forkVec = new THREE.Vector3(0, axleCenter.y - stanchionTopL.y, axleCenter.z - stanchionTopL.z);
  const forkLenTotal = forkVec.length();
  const forkDir = forkVec.clone().normalize();
  const forkQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), forkDir);

  // Connected frame headtube tucked seamlessly between upper & lower crowns along forkDir
  const htTop = new THREE.Vector3(0, -0.022, 0.012);
  const htBot = htTop.clone().addScaledVector(forkDir, 0.145);
  const headtube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.145, 12), stemRedMat);
  placeBetween(headtube, htTop, htBot);
  root.add(headtube);

  const spacerRing = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.022, 12), carbonMat);
  spacerRing.position.copy(htTop).addScaledVector(forkDir, -0.008);
  spacerRing.quaternion.copy(forkQuat);
  root.add(spacerRing);

  const topTubeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.048, -0.022),
    new THREE.Vector3(0, -0.105, 0.14),
    new THREE.Vector3(0, -0.175, 0.36)
  ]);
  root.add(new THREE.Mesh(createTaperedTube(
    topTubeCurve, 8, 8,
    (t) => THREE.MathUtils.lerp(0.027, 0.021, t),
    () => ({ rx: 0.82, ry: 1.15 })
  ), carbonMat));

  const downTubeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.088, -0.095),
    new THREE.Vector3(0, -0.195, 0.12),
    new THREE.Vector3(0, -0.305, 0.36)
  ]);
  root.add(new THREE.Mesh(createTaperedTube(
    downTubeCurve, 8, 8,
    (t) => THREE.MathUtils.lerp(0.030, 0.026, t),
    () => ({ rx: 0.90, ry: 1.12 })
  ), carbonMat));

  // Fork / Steerer Pivot (turns smoothly with steering input)
  const forkPivot = new THREE.Group();
  forkPivot.userData.dynamic = true;
  root.add(forkPivot);

  // =========================================================================
  // 1) TAPERED SHAPED CARBON RISER HANDLEBAR (35mm clamp -> 22.2mm grip zone)
  // =========================================================================
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.44, 0.030, 0.072),
    new THREE.Vector3(-0.29, 0.024, 0.036),
    new THREE.Vector3(-0.14, 0.008, 0.007),
    new THREE.Vector3(-0.06, 0.000, 0.000),
    new THREE.Vector3( 0.00, 0.000, 0.000),
    new THREE.Vector3( 0.06, 0.000, 0.000),
    new THREE.Vector3( 0.14, 0.008, 0.007),
    new THREE.Vector3( 0.29, 0.024, 0.036),
    new THREE.Vector3( 0.44, 0.030, 0.072)
  ]);
  const barRadius = (t) => {
    const d = Math.abs(t - 0.5);
    if (d <= 0.07) return 0.0175;
    const f = THREE.MathUtils.smoothstep(d, 0.07, 0.24);
    return THREE.MathUtils.lerp(0.0175, 0.0118, f);
  };
  forkPivot.add(new THREE.Mesh(createTaperedTube(barCurve, 26, 10, barRadius), carbonMat));

  // Subtle metallic alignment rings flanking stem
  for (const sx of [-0.044, 0.044]) {
    const alignRing = new THREE.Mesh(new THREE.TorusGeometry(0.0176, 0.0012, 5, 14), machinedSteelMat);
    alignRing.rotation.y = Math.PI * 0.5;
    alignRing.position.set(sx, 0, 0);
    forkPivot.add(alignRing);
  }

  // =========================================================================
  // 2) BEVELED CNC DIRECT-MOUNT STEM, FACEPLATES & SOCKET BOLTS
  // =========================================================================
  const stemShape = createRoundedRectShape(0.072, 0.038, 0.009);
  const stemGeo = new THREE.ExtrudeGeometry(stemShape, {
    depth: 0.072, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.004, bevelThickness: 0.004, curveSegments: 5
  });
  stemGeo.center();
  const stemBody = new THREE.Mesh(stemGeo, stemRedMat);
  stemBody.position.set(0, -0.006, 0.028);
  forkPivot.add(stemBody);

  // Dual split CNC front faceplate straps wrapping the bar clamp
  const strapShape = createRoundedRectShape(0.022, 0.042, 0.005);
  const strapGeo = new THREE.ExtrudeGeometry(strapShape, {
    depth: 0.020, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.002, bevelThickness: 0.002, curveSegments: 4
  });
  strapGeo.center();
  for (const sx of [-0.023, 0.023]) {
    const strap = new THREE.Mesh(strapGeo, darkAlloyMat);
    strap.position.set(sx, 0.0, -0.010);
    forkPivot.add(strap);
  }

  // 4 stainless M5 socket bolts
  const boltHeadGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 0.006, 8);
  for (const bx of [-0.023, 0.023]) {
    for (const by of [-0.014, 0.014]) {
      const head = new THREE.Mesh(boltHeadGeo, machinedSteelMat);
      head.rotation.x = Math.PI * 0.5;
      head.position.set(bx, by, -0.022);
      forkPivot.add(head);
    }
  }

  // Recessed headset top cap + anodized bolt
  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.021, 0.009, 14), kashimaMat);
  topCap.position.set(0, 0.017, 0.041);
  topCap.rotation.x = 0.14;
  const capBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.011, 8), darkAlloyMat);
  capBolt.position.set(0, 0.0185, 0.041);
  capBolt.rotation.x = 0.14;
  forkPivot.add(topCap, capBolt);

  // Upright orthonormal frame along handlebar curve:
  // +X runs left-to-right, +Y points upward, +Z points back toward the rider.
  const barUpHint = new THREE.Vector3(0, 1, 0);
  function makeBarFrame(u) {
    const pos = barCurve.getPointAt(u);
    const xAxis = barCurve.getTangentAt(u).normalize();
    const yAxis = barUpHint.clone().addScaledVector(xAxis, -barUpHint.dot(xAxis)).normalize();
    const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
    const mat = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
    const quat = new THREE.Quaternion().setFromRotationMatrix(mat);
    const grp = new THREE.Group();
    grp.position.copy(pos);
    grp.quaternion.copy(quat);
    return { grp, pos, quat };
  }

  // Shared optimized geometries
  const palmHullGeo = createGlovePalmGeo();
  const mcShape = createRoundedRectShape(0.056, 0.019, 0.005);
  const mcGeo = new THREE.ExtrudeGeometry(mcShape, {
    depth: 0.022, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.002, bevelThickness: 0.002, curveSegments: 4
  });
  mcGeo.center();

  // =========================================================================
  // 3) TEXTURED LOCK-ON GRIPS, 4) SCULPTED BRAKE LEVERS & SHIFTER, 5) CABLES
  // =========================================================================
  const leverL = new THREE.Group();
  const leverR = new THREE.Group();
  leverL.userData.dynamic = true;
  leverR.userData.dynamic = true;
  const handAnchors = [];
  const fingerIndexRefs = [];

  for (const side of [-1, 1]) {
    const isLeft = side < 0;
    const outX = isLeft ? -1 : 1; // Always points OUTWARD toward the bar end
    const uGrip = isLeft ? 0.105 : 0.895;
    const { grp: gripFrame, pos: gripPos, quat: gripQuat } = makeBarFrame(uGrip);

    // Textured ribbed lock-on rubber sleeve
    const gripLen = 0.132;
    const gripMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0168, 0.0168, gripLen, 14, 1, false),
      gripRubberMat
    );
    gripMesh.rotation.z = Math.PI * 0.5;
    gripFrame.add(gripMesh);

    // Subtle inner mini-flange
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.020, 0.008, 12), rubberSealMat);
    flange.rotation.z = Math.PI * 0.5;
    flange.position.x = -outX * gripLen * 0.48;
    gripFrame.add(flange);

    // Dual anodized lock-on collars with pinch-bolt lugs
    for (const cxLocal of [-gripLen * 0.44, gripLen * 0.44]) {
      const cx = outX * cxLocal;
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0185, 0.0185, 0.012, 12),
        cxLocal < 0 ? stemRedMat : darkAlloyMat
      );
      collar.rotation.z = Math.PI * 0.5;
      collar.position.x = cx;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.011, 6), machinedSteelMat);
      bolt.rotation.x = Math.PI * 0.5;
      bolt.position.set(cx, 0.006, 0.018);
      gripFrame.add(collar, bolt);
    }

    // Chamfered alloy bar-end plug
    const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.0162, 0.0178, 0.012, 12), darkAlloyMat);
    plug.rotation.z = Math.PI * 0.5;
    plug.position.x = outX * gripLen * 0.52;
    gripFrame.add(plug);

    forkPivot.add(gripFrame);

    // 4) Hydraulic Brake Master Cylinder, Clamp & Sculpted 1-Finger Curved Blade
    const uBrake = isLeft ? 0.255 : 0.745;
    const { grp: brakeFrame } = makeBarFrame(uBrake);

    const clampBand = new THREE.Mesh(new THREE.TorusGeometry(0.0135, 0.0042, 6, 12), darkAlloyMat);
    clampBand.rotation.y = Math.PI * 0.5;
    brakeFrame.add(clampBand);

    const mcBody = new THREE.Mesh(mcGeo, darkAlloyMat);
    mcBody.position.set(outX * 0.024, 0.005, -0.022);
    mcBody.rotation.y = outX * -0.30;
    brakeFrame.add(mcBody);

    // Reservoir lid plate, reach adjuster & stainless banjo bolt
    const resLid = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.004, 10), machinedSteelMat);
    resLid.position.set(outX * 0.010, 0.016, -0.020);
    const reachKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.012, 8), stemRedMat);
    reachKnob.rotation.z = Math.PI * 0.5;
    reachKnob.position.set(outX * 0.054, 0.003, -0.029);
    const banjo = new THREE.Mesh(new THREE.CylinderGeometry(0.0052, 0.0052, 0.011, 8), machinedSteelMat);
    banjo.rotation.x = Math.PI * 0.5;
    banjo.position.set(outX * -0.003, 0.004, -0.036);
    brakeFrame.add(resLid, reachKnob, banjo);

    // Curved ergonomic 1-finger brake lever blade on hinged pivot
    const lPivot = isLeft ? leverL : leverR;
    lPivot.position.set(outX * 0.044, 0.006, -0.034);
    const bladeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(outX * 0.032, 0.002, -0.020),
      new THREE.Vector3(outX * 0.068, 0.001, -0.025),
      new THREE.Vector3(outX * 0.088, 0.000, -0.009)
    ]);
    const blade = new THREE.Mesh(
      createTaperedTube(
        bladeCurve, 8, 6,
        (t) => THREE.MathUtils.lerp(0.0058, 0.0068, t),
        () => ({ rx: 0.65, ry: 1.45 })
      ),
      machinedSteelMat
    );
    lPivot.add(blade);
    brakeFrame.add(lPivot);

    // Trigger Shifter Pod mounted neatly beneath right brake clamp
    if (!isLeft) {
      const podShape = createRoundedRectShape(0.034, 0.020, 0.005);
      const podGeo = new THREE.ExtrudeGeometry(podShape, {
        depth: 0.024, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.002, bevelThickness: 0.002, curveSegments: 4
      });
      podGeo.center();
      const shifterPod = new THREE.Mesh(podGeo, darkAlloyMat);
      shifterPod.position.set(-0.012, -0.024, 0.006);
      const paddleMain = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.005, 0.012), machinedSteelMat);
      paddleMain.position.set(-0.002, -0.036, 0.018);
      paddleMain.rotation.y = 0.25;
      const paddleSub = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.004, 0.009), darkAlloyMat);
      paddleSub.position.set(0.008, -0.031, 0.002);
      paddleSub.rotation.y = 0.20;
      brakeFrame.add(shifterPod, paddleMain, paddleSub);
    }

    forkPivot.add(brakeFrame);

    // =========================================================================
    // 8) NATURAL RIDER GLOVED HAND, ARTICULATED FINGERS & TAPERED FOREARM
    // =========================================================================
    const handGrp = new THREE.Group();
    handGrp.userData.dynamic = true;
    handGrp.position.copy(gripPos);
    handGrp.quaternion.copy(gripQuat);

    const palmOffset = new THREE.Group();
    palmOffset.position.set(outX * -0.004, 0.011, 0.010);
    palmOffset.rotation.set(0.14, outX * -0.06, 0);
    handGrp.add(palmOffset);

    // Organic sculpted gloved hand hull cupping smoothly around the grip
    const palmMesh = new THREE.Mesh(palmHullGeo, gloveMat);
    palmMesh.position.set(0, 0.008, 0.016);
    palmOffset.add(palmMesh);

    // Sleek contoured TPU knuckle guard ridge seated flush across front knuckles
    const knuckleBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.0058, 0.056, 2, 6), tpuGuardMat);
    knuckleBar.rotation.z = Math.PI * 0.5;
    knuckleBar.scale.set(1.0, 0.72, 1.35);
    knuckleBar.position.set(0, 0.016, -0.013);
    palmOffset.add(knuckleBar);

    // 3 articulated 2-segment fingers wrapping naturally over & around the grip
    const fingerSpecs = [
      { x: -0.006, len1: 0.028, len2: 0.024, r: 0.0088 }, // middle
      { x:  0.014, len1: 0.026, len2: 0.022, r: 0.0084 }, // ring
      { x:  0.032, len1: 0.022, len2: 0.018, r: 0.0074 }  // pinky
    ];
    for (const fs of fingerSpecs) {
      const fg = new THREE.Group();
      fg.position.set(outX * fs.x, 0.011, -0.018);
      const prox = new THREE.Mesh(new THREE.CapsuleGeometry(fs.r, fs.len1, 2, 6), gloveMat);
      prox.rotation.x = Math.PI * 0.5 + 0.42;
      prox.position.set(0, -0.005, -0.011);
      const dist = new THREE.Mesh(new THREE.CapsuleGeometry(fs.r * 0.90, fs.len2, 2, 6), suedeMat);
      dist.rotation.x = Math.PI * 0.92;
      dist.position.set(0, -0.023, -0.022);
      fg.add(prox, dist);
      palmOffset.add(fg);
    }

    // Natural opposing thumb wrapping underneath the inner collar
    const thumbGrp = new THREE.Group();
    thumbGrp.position.set(outX * -0.041, 0.001, 0.010);
    const thumbProx = new THREE.Mesh(new THREE.CapsuleGeometry(0.0092, 0.024, 2, 6), gloveMat);
    thumbProx.rotation.set(0.35, 0.0, outX * 0.95);
    thumbProx.position.set(outX * -0.008, -0.010, -0.014);
    const thumbDist = new THREE.Mesh(new THREE.CapsuleGeometry(0.0084, 0.020, 2, 6), suedeMat);
    thumbDist.rotation.set(0.25, outX * -0.35, outX * 1.48);
    thumbDist.position.set(outX * 0.008, -0.019, -0.024);
    thumbGrp.add(thumbProx, thumbDist);
    palmOffset.add(thumbGrp);

    // Articulated 2-segment braking index finger resting over curved lever blade
    const idxPivot = new THREE.Group();
    idxPivot.userData.dynamic = true;
    idxPivot.position.set(outX * -0.029, 0.011, -0.018);
    idxPivot.rotation.y = outX * 0.24;
    const idxProx = new THREE.Mesh(new THREE.CapsuleGeometry(0.0084, 0.030, 2, 6), gloveMat);
    idxProx.rotation.x = Math.PI * 0.5 + 0.14;
    idxProx.position.set(0, -0.002, -0.018);
    const idxTip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0076, 0.024, 2, 6), suedeMat);
    idxTip.rotation.x = Math.PI * 0.5 + 0.68;
    idxTip.position.set(0, -0.014, -0.039);
    idxPivot.add(idxProx, idxTip);
    palmOffset.add(idxPivot);
    fingerIndexRefs.push(idxPivot);

    // Neoprene glove wrist cuff + subtle crimson velcro closure strap seamlessly bridging sleeve
    const gloveCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.036, 12), rubberSealMat);
    gloveCuff.rotation.x = Math.PI * 0.5;
    gloveCuff.scale.set(1.16, 1.0, 0.72);
    gloveCuff.position.set(outX * 0.004, 0.001, 0.056);
    const wristStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0278, 0.0292, 0.015, 12), cuffAccentMat);
    wristStrap.rotation.x = Math.PI * 0.5;
    wristStrap.scale.set(1.18, 1.0, 0.74);
    wristStrap.position.set(outX * 0.004, 0.002, 0.052);
    palmOffset.add(gloveCuff, wristStrap);

    // Anatomically tapered elliptical forearm (v=0 wrist cuff -> v=1 elbow/shoulder)
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(outX * 0.004, -0.001, 0.058),
      new THREE.Vector3(outX * 0.044, -0.026, 0.215),
      new THREE.Vector3(outX * 0.115, -0.062, 0.420)
    ]);
    const armGeo = createTaperedTube(
      armCurve, 12, 10,
      (t) => THREE.MathUtils.lerp(0.027, 0.044, Math.pow(t, 0.78)),
      (t) => ({ rx: THREE.MathUtils.lerp(1.16, 1.04, t), ry: THREE.MathUtils.lerp(0.75, 0.88, t) }),
      barUpHint
    );
    if (isLeft) {
      const uv = armGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 0.5 - uv.getX(i));
    }
    const forearm = new THREE.Mesh(armGeo, jerseyMat);
    palmOffset.add(forearm);

    mergeStaticByMaterial(palmOffset);
    mergeStaticByMaterial(idxPivot);
    forkPivot.add(handGrp);
    handAnchors.push({ grp: handGrp, baseQuat: handGrp.quaternion.clone(), side });
  }

  // 5) Braided Hydraulic Brake Hoses + Shifter Cable looping cleanly into lower crown
  const hoseLCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.220, 0.016, -0.012),
    new THREE.Vector3(-0.155, -0.014, -0.098),
    new THREE.Vector3(-0.062, -0.072, -0.145),
    new THREE.Vector3(-0.018, -0.102, -0.130)
  ]);
  const hoseRCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3( 0.220, 0.016, -0.012),
    new THREE.Vector3( 0.145, -0.024, -0.106),
    new THREE.Vector3( 0.056, -0.076, -0.146),
    new THREE.Vector3( 0.018, -0.102, -0.130)
  ]);
  const shiftCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3( 0.205, -0.012, 0.018),
    new THREE.Vector3( 0.128, -0.050, -0.072),
    new THREE.Vector3( 0.058, -0.088, -0.118),
    new THREE.Vector3( 0.016, -0.104, -0.118)
  ]);
  forkPivot.add(
    new THREE.Mesh(new THREE.TubeGeometry(hoseLCurve, 14, 0.0038, 5, false), cableMat),
    new THREE.Mesh(new THREE.TubeGeometry(hoseRCurve, 14, 0.0038, 5, false), cableMat),
    new THREE.Mesh(new THREE.TubeGeometry(shiftCableCurve, 12, 0.0024, 5, false), rubberSealMat)
  );
  const cableClip = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.012, 8), rubberSealMat);
  cableClip.rotation.z = Math.PI * 0.5;
  cableClip.position.set(0.0, -0.094, -0.138);
  forkPivot.add(cableClip);

  // =========================================================================
  // 6) DUAL-CROWN DOWNHILL SUSPENSION FORK (Collinear Rake + Tire Clearance!)
  // =========================================================================
  const upperCrownShape = createRoundedRectShape(0.214, 0.054, 0.018);
  const upperCrownGeo = new THREE.ExtrudeGeometry(upperCrownShape, {
    depth: 0.016, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.003, bevelThickness: 0.003, curveSegments: 5
  });
  upperCrownGeo.center();
  const upperCrown = new THREE.Mesh(upperCrownGeo, darkAlloyMat);
  upperCrown.rotation.x = Math.PI * 0.5;
  upperCrown.position.set(0, -0.046, -0.040);
  forkPivot.add(upperCrown);

  const lowerCrown = new THREE.Mesh(upperCrownGeo, darkAlloyMat);
  lowerCrown.rotation.x = Math.PI * 0.5;
  lowerCrown.position.set(0, -0.098, -0.130);
  forkPivot.add(lowerCrown);

  const forkSuspension = new THREE.Group();
  forkSuspension.userData.dynamic = true;
  forkPivot.add(forkSuspension);

  // Seal & legTop positioned so distance from axleCenter > tire outer radius (0.275m)
  const LEG_TOP_S = 0.175;
  for (const sx of [-0.082, 0.082]) {
    const pTop = new THREE.Vector3(sx, stanchionTopL.y, stanchionTopL.z);
    const pLegTop = pTop.clone().addScaledVector(forkDir, LEG_TOP_S);
    const pAxle = pTop.clone().addScaledVector(forkDir, forkLenTotal);

    // Anodized compression/air preload top-cap clicker dials (blue right, red left)
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.019, 0.014, 12),
      sx > 0 ? anodizedBlueMat : anodizedRedCapMat
    );
    cap.position.copy(pTop).addScaledVector(forkDir, -0.008);
    cap.quaternion.copy(forkQuat);
    const dialKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.010, 8), machinedSteelMat);
    dialKnob.position.copy(pTop).addScaledVector(forkDir, -0.016);
    dialKnob.quaternion.copy(forkQuat);
    forkPivot.add(cap, dialKnob);

    // Upper Kashima gold stanchion tube (telescopes deeply inside lower leg)
    const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, forkLenTotal * 0.68, 12), kashimaMat);
    placeBetween(stanchion, pTop, pTop.clone().addScaledVector(forkDir, forkLenTotal * 0.68));
    forkPivot.add(stanchion);

    // Ribbed rubber dust wiper seal capping magnesium lower leg
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.0245, 0.0245, 0.020, 12), rubberSealMat);
    seal.position.copy(pLegTop).addScaledVector(forkDir, -0.004);
    seal.quaternion.copy(forkQuat);
    forkSuspension.add(seal);

    // Lower magnesium slider leg
    const lowerLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.0235, 0.0195, pLegTop.distanceTo(pAxle) + 0.02, 12), darkAlloyMat);
    placeBetween(lowerLeg, pLegTop, pAxle);
    forkSuspension.add(lowerLeg);

    // Dropout axle clamp boss
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.028, 10), machinedSteelMat);
    boss.rotation.z = Math.PI * 0.5;
    boss.position.copy(pAxle);
    forkSuspension.add(boss);
  }

  // Structural forged fork arch spanning directly across the two lower leg tops
  const archCenter = new THREE.Vector3(0, stanchionTopL.y, stanchionTopL.z).addScaledVector(forkDir, LEG_TOP_S + 0.018);
  const forkArch = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.0115, 7, 16, Math.PI), darkAlloyMat);
  forkArch.position.copy(archCenter);
  // Lean arch slightly backward from perpendicular so it clears the tire tightly
  forkArch.quaternion.copy(forkQuat);
  forkArch.rotateX(-0.92);
  forkSuspension.add(forkArch);

  // =========================================================================
  // 7) REALISTIC SPINNING FRONT WHEEL (84 LUGS, 28 SPOKES, 203mm ROTOR & FENDER)
  // =========================================================================
  const W_R = 0.228;
  const TIRE_TUBE = 0.036;

  // Sleek tapered carbon MTB marshguard hugging the tire crown tightly
  const mudguard = new THREE.Mesh(
    createMarshguardGeo(W_R + TIRE_TUBE + 0.010, -0.24, 0.52, 0.076, 12, 4),
    fenderMat
  );
  mudguard.position.copy(axleCenter);
  forkSuspension.add(mudguard);

  const wheelPivot = new THREE.Group();
  wheelPivot.userData.dynamic = true;
  wheelPivot.position.copy(axleCenter);
  forkSuspension.add(wheelPivot);

  // Swap Torus UVs so texture X spans across tire width and texture Y repeats around tread
  const tireGeo = new THREE.TorusGeometry(W_R, TIRE_TUBE, 12, 30);
  const tUv = tireGeo.attributes.uv;
  for (let i = 0; i < tUv.count; i++) {
    const oldU = tUv.getX(i);
    const oldV = tUv.getY(i);
    tUv.setXY(i, oldV, oldU * 6.0);
  }
  const tireCarcass = new THREE.Mesh(tireGeo, tireMat);
  tireCarcass.rotation.y = Math.PI * 0.5;
  wheelPivot.add(tireCarcass);

  const rimR = W_R - TIRE_TUBE + 0.004;
  const alloyRim = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.013, 8, 28), rimMat);
  alloyRim.rotation.y = Math.PI * 0.5;
  wheelPivot.add(alloyRim);

  // Small metallic Presta valve stem
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.022, 6), machinedSteelMat);
  valve.position.set(0, rimR - 0.018, 0);
  wheelPivot.add(valve);

  // 84 staggered low-profile angled rubber tread lugs (1 draw call!)
  const lugCount = 84;
  const lugGeo = new THREE.BoxGeometry(0.016, 0.008, 0.015);
  const lugs = new THREE.InstancedMesh(lugGeo, lugMat, lugCount);
  const ld = new THREE.Object3D();
  for (let i = 0; i < lugCount; i++) {
    const ring = i % 3;
    const step = Math.floor(i / 3);
    const a = ((step + ring * 0.33) / 28) * Math.PI * 2;
    const xOff = ring === 0 ? 0 : (ring === 1 ? -0.022 : 0.022);
    const tiltZ = ring === 0 ? 0 : (ring === 1 ? 0.42 : -0.42);
    const yawY = ring === 0 ? 0 : (ring === 1 ? 0.28 : -0.28);
    const rr = W_R + (ring === 0 ? 0.036 : 0.032);
    ld.position.set(xOff, Math.cos(a) * rr, Math.sin(a) * rr);
    ld.rotation.set(-a, yawY, tiltZ);
    ld.scale.set(ring === 0 ? 1.15 : 0.78, 1.0, ring === 0 ? 0.85 : 1.05);
    ld.updateMatrix();
    lugs.setMatrixAt(i, ld.matrix);
  }
  lugs.instanceMatrix.needsUpdate = true;
  wheelPivot.add(lugs);

  // Anodized crimson CNC hub + flanges
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.118, 12), stemRedMat);
  hub.rotation.z = Math.PI * 0.5;
  wheelPivot.add(hub);
  for (const fx of [-0.032, 0.032]) {
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.006, 12), stemRedMat);
    flange.rotation.z = Math.PI * 0.5;
    flange.position.x = fx;
    wheelPivot.add(flange);
  }

  // 203mm Drilled Stainless Disc Rotor (alpha cutout on left side)
  const discRotor = new THREE.Mesh(new THREE.CircleGeometry(0.088, 22), rotorMat);
  discRotor.rotation.y = Math.PI * 0.5;
  discRotor.position.x = -0.056;
  wheelPivot.add(discRotor);

  // 28 tangentially laced crossed stainless steel spokes (1 draw call, open 4-sided tubes!)
  const spokeCount = 28;
  const spokeGeo = new THREE.CylinderGeometry(0.0014, 0.0014, 1.0, 4, 1, true);
  const spokes = new THREE.InstancedMesh(spokeGeo, machinedSteelMat, spokeCount);
  const spStart = new THREE.Vector3();
  const spEnd = new THREE.Vector3();
  const spDir = new THREE.Vector3();
  const spQ = new THREE.Quaternion();
  const spMat = new THREE.Matrix4();
  const spScale = new THREE.Vector3();
  const upY = new THREE.Vector3(0, 1, 0);

  for (let i = 0; i < spokeCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const crossDir = (Math.floor(i / 2) % 2 === 0) ? 1 : -1;
    const aRim = (i / spokeCount) * Math.PI * 2;
    const aHub = aRim + crossDir * 0.62;
    spStart.set(side * 0.032, Math.cos(aHub) * 0.028, Math.sin(aHub) * 0.028);
    spEnd.set(0, Math.cos(aRim) * (rimR - 0.007), Math.sin(aRim) * (rimR - 0.007));
    spDir.subVectors(spEnd, spStart);
    const len = spDir.length();
    spDir.normalize();
    spQ.setFromUnitVectors(upY, spDir);
    spScale.set(1, len, 1);
    const mid = spStart.clone().addScaledVector(spDir, len * 0.5);
    spMat.compose(mid, spQ, spScale);
    spokes.setMatrixAt(i, spMat);
  }
  spokes.instanceMatrix.needsUpdate = true;
  wheelPivot.add(spokes);

  // Merge static same-material meshes inside each rigid pivot for mobile draw-call efficiency
  mergeStaticByMaterial(root);
  mergeStaticByMaterial(forkPivot);
  mergeStaticByMaterial(forkSuspension);
  mergeStaticByMaterial(wheelPivot);

  // =========================================================================
  // RESPONSIVE RESIZE, THEME SYNC & ANIMATION UPDATE
  // =========================================================================
  let brakeLerp = 0;
  let brakeDive = 0;
  const wristTwistQuat = new THREE.Quaternion();
  const wristAxis = new THREE.Vector3(0, 1, 0);

  function resize(w, h) {
    const aspect = w / Math.max(1, h);
    camera.aspect = aspect;
    if (aspect < 1.0) {
      const t = THREE.MathUtils.clamp((1.0 - aspect) / 0.58, 0, 1);
      camera.fov = THREE.MathUtils.lerp(64, 78, t);
      baseY = THREE.MathUtils.lerp(-0.278, -0.355, t);
      baseZ = THREE.MathUtils.lerp(-0.57, -0.66, t);
    } else {
      camera.fov = 64;
      baseY = -0.278;
      baseZ = -0.57;
    }
    camera.updateProjectionMatrix();
  }
  resize(window.innerWidth, window.innerHeight);

  function syncTheme(th, envTex) {
    scene.environment = envTex;
    sun.color.setHex(th.sunColor);
    sun.intensity = th.sunIntensity * 0.85;
    sun.position.set(th.sunDir.x * 6, Math.max(2.5, th.sunDir.y * 6), Math.max(1.5, -th.sunDir.z * 5));
    hemi.color.setHex(th.hemiSky);
    hemi.groundColor.setHex(th.hemiGround);
  }

  function update(state, effectivePedal, braking, dt, isStairs) {
    // Support legacy call signature update(state, keys, dt, isStairs)
    if (typeof effectivePedal === 'object' && effectivePedal !== null) {
      isStairs = dt;
      dt = braking;
      braking = effectivePedal.down ? 1 : 0;
      effectivePedal = effectivePedal.up ? 1 : 0;
    } else {
      braking = braking ? 1 : 0;
      effectivePedal = effectivePedal ? 1 : 0;
    }

    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    const isGrounded = state.grounded !== undefined
      ? Boolean(state.grounded)
      : (state.h - (state.groundH || 0)) < 0.06;
    const grounded = state.mode === 'racing' && isGrounded;
    const pedaling = (effectivePedal && grounded) ? 1 : 0;

    // Smooth brake lever squeeze + front-fork dive under braking
    brakeLerp = THREE.MathUtils.lerp(brakeLerp, braking, Math.min(1, safeDt * 18));
    brakeDive = THREE.MathUtils.lerp(brakeDive, (braking && grounded) ? 0.036 : 0, Math.min(1, safeDt * 8));

    // Suspension travel along true collinear fork rake axis + surface micro-chatter + wall rattle
    const vib = grounded
      ? (isStairs ? Math.sin(state.s * 7.5) * 0.016 : Math.sin(state.s * 2.8) * 0.004)
      : 0;
    const swayX = Math.sin(state.pedalPhase) * 0.018 * pedaling;
    const swayY = Math.abs(Math.cos(state.pedalPhase)) * 0.010 * pedaling;
    const wallGrind = state.wallGrind || 0;
    const wallBuzz = wallGrind > 0.08 ? Math.sin((state.time || 0) * 65) * wallGrind * 0.042 : 0;
    const landingPitch = state.landingPitch || 0;
    const totalFork = THREE.MathUtils.clamp((state.forkComp || 0) + brakeDive, -0.07, 0.25);

    root.position.set(swayX, baseY - totalFork * 0.16 + swayY + vib, baseZ);
    root.rotation.set(
      -0.17 + landingPitch - brakeDive * 0.35 + (state.vertVel > 0 ? Math.min(0.20, state.vertVel * 0.030) : Math.max(-0.08, state.vertVel * 0.014)),
      0,
      -state.steer * 0.13 + swayX * 1.3 + wallBuzz * 0.55
    );

    // Steering counter-turn + scrape rattle
    forkPivot.rotation.y = -state.steer * 0.27 + wallBuzz;

    // Subtle wrist counter-twist so forearms stay naturally anchored toward shoulders
    for (const h of handAnchors) {
      wristTwistQuat.setFromAxisAngle(wristAxis, state.steer * 0.09);
      h.grp.quaternion.copy(h.baseQuat).multiply(wristTwistQuat);
    }

    // Telescoping fork travel STRICTLY along collinear stanchion axis (up-back = -forkDir)
    const travel = totalFork * 0.22 + vib * 0.5;
    forkSuspension.position.copy(forkDir).multiplyScalar(-travel);

    // Front wheel rotation
    wheelPivot.rotation.x = -state.wheelRot;

    // Hydraulic lever squeeze (pull toward +Z grip on both sides) & index finger curl down onto blade
    leverL.rotation.y = brakeLerp * 0.30;
    leverR.rotation.y = -brakeLerp * 0.30;
    for (const idxP of fingerIndexRefs) {
      idxP.rotation.x = -brakeLerp * 0.36;
      idxP.position.z = -0.018 + brakeLerp * 0.008;
    }
  }

  return { scene, camera, resize, syncTheme, update };
}
