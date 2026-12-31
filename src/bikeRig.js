import * as THREE from 'three';

// =========================================================================
// HERO-QUALITY FIRST-PERSON 3D DOWNHILL MTB & RIDER RIG
// Rendered in its own scene with synced PMREM environment & sun lighting
// so it looks tack-sharp, metallic, and never clips through alley walls.
// =========================================================================
export function createBikeRig(T, initialEnv) {
  const scene = new THREE.Scene();
  scene.environment = initialEnv;

  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.04, 10);
  camera.position.set(0, 0, 0);

  // Synced lights (updated whenever lighting theme switches)
  const hemi = new THREE.HemisphereLight(0x9fc6ef, 0x6b5642, 1.3);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.7);
  sun.position.set(3, 5, 2.5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x7ca7d6, 0.9);
  rim.position.set(-3, 2, -2);
  scene.add(rim);

  // Materials
  const carbonMat = new THREE.MeshStandardMaterial({
    map: T.carbon.map, normalMap: T.carbon.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.34, metalness: 0.32
  });
  const redCncMat = new THREE.MeshStandardMaterial({
    color: 0xb82424, roughness: 0.24, metalness: 0.88
  });
  const kashimaMat = new THREE.MeshStandardMaterial({
    color: 0xd4a448, roughness: 0.16, metalness: 0.92
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x22262d, roughness: 0.32, metalness: 0.82
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8d0, roughness: 0.22, metalness: 0.94
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: 0x16181c, roughness: 0.88, metalness: 0.04
  });
  const tireMat = new THREE.MeshStandardMaterial({
    map: T.tire.map, normalMap: T.tire.normalMap,
    normalScale: new THREE.Vector2(1.8, 1.8),
    color: 0xb0b6c0, roughness: 0.72, metalness: 0.08
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x262b33, roughness: 0.28, metalness: 0.78
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: T.jersey.map, normalMap: T.jersey.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.86, metalness: 0.0
  });
  const gloveDarkMat = new THREE.MeshStandardMaterial({
    color: 0x262b34, roughness: 0.74, metalness: 0.08
  });
  const knuckleMat = new THREE.MeshStandardMaterial({
    color: 0x16191f, roughness: 0.34, metalness: 0.3
  });
  const accentLMat = new THREE.MeshStandardMaterial({ color: 0xc2302c, roughness: 0.45 });
  const accentRMat = new THREE.MeshStandardMaterial({ color: 0xe0aa1e, roughness: 0.45 });

  // Root Pivot (sits in front of GoPro chest mount)
  const root = new THREE.Group();
  root.position.set(0, -0.34, -0.56);
  root.rotation.x = -0.18;
  scene.add(root);

  // Subtle frame headtube / top tube peek beneath stem
  const headtube = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.22, 16), redCncMat);
  headtube.position.set(0, -0.14, 0.05);
  headtube.rotation.x = 0.42;
  root.add(headtube);

  const topTube = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.052, 0.32), carbonMat);
  topTube.position.set(0, -0.16, 0.20);
  topTube.rotation.x = -0.12;
  root.add(topTube);

  // Fork / Steerer Pivot (turns cleanly with steering input!)
  const forkPivot = new THREE.Group();
  root.add(forkPivot);

  // 1) Ergonomic Curved Carbon Riser Handlebar (CatmullRomCurve3!)
  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.46, 0.032, 0.072),
    new THREE.Vector3(-0.28, 0.022, 0.030),
    new THREE.Vector3(-0.11, 0.004, 0.004),
    new THREE.Vector3( 0.00, 0.000, 0.000),
    new THREE.Vector3( 0.11, 0.004, 0.004),
    new THREE.Vector3( 0.28, 0.022, 0.030),
    new THREE.Vector3( 0.46, 0.032, 0.072)
  ]);
  const handlebar = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 36, 0.0175, 14, false), carbonMat);
  forkPivot.add(handlebar);

  // 2) CNC Red Direct-Mount Stem + Top Cap + 4 Silver Allen Bolts
  const stemBody = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.044, 0.088), redCncMat);
  stemBody.position.set(0, -0.006, 0.028);
  forkPivot.add(stemBody);
  const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 16), kashimaMat);
  topCap.position.set(0, 0.022, 0.042);
  forkPivot.add(topCap);
  for (const bx of [-0.022, 0.022]) {
    for (const by of [-0.016, 0.012]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.016, 8), steelMat);
      bolt.rotation.x = Math.PI * 0.5;
      bolt.position.set(bx, by, -0.016);
      forkPivot.add(bolt);
    }
  }

  // 3) Ribbed Lock-On Grips + Red Anodized Lock Collars + End Plugs
  for (const side of [-1, 1]) {
    const gx = side * 0.365;
    const gripGrp = new THREE.Group();
    gripGrp.position.set(gx, 0.027, 0.049);
    gripGrp.rotation.y = side * -0.22;
    gripGrp.rotation.z = side * 0.06;

    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.145, 14), gripMat);
    grip.rotation.z = Math.PI * 0.5;
    gripGrp.add(grip);

    for (const cx of [-0.072, 0.072]) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0245, 0.0245, 0.012, 14), redCncMat);
      collar.rotation.z = Math.PI * 0.5;
      collar.position.x = cx;
      gripGrp.add(collar);
    }
    const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.01, 14), alloyMat);
    plug.rotation.z = Math.PI * 0.5;
    plug.position.x = side * 0.082;
    gripGrp.add(plug);
    forkPivot.add(gripGrp);
  }

  // 4) Articulated Hydraulic Brake Levers (squeeze inward when braking!)
  const leverL = new THREE.Group();
  leverL.position.set(-0.245, 0.014, 0.018);
  const leverLBlade = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.010, 0.020), steelMat);
  leverLBlade.position.set(-0.048, -0.008, -0.036);
  leverLBlade.rotation.y = 0.25;
  leverL.add(leverLBlade);
  const clampL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.034, 0.046), alloyMat);
  leverL.add(clampL);
  forkPivot.add(leverL);

  const leverR = new THREE.Group();
  leverR.position.set(0.245, 0.014, 0.018);
  const leverRBlade = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.010, 0.020), steelMat);
  leverRBlade.position.set(0.048, -0.008, -0.036);
  leverRBlade.rotation.y = -0.25;
  leverR.add(leverRBlade);
  const clampR = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.034, 0.046), alloyMat);
  leverR.add(clampR);
  forkPivot.add(leverR);

  // 5) Braided Hydraulic Brake Hoses looping naturally in front of stem
  const hoseL = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.23, 0.014, -0.008),
      new THREE.Vector3(-0.16, -0.02, -0.10),
      new THREE.Vector3(-0.04, -0.11, -0.08),
      new THREE.Vector3( 0.01, -0.18, -0.02)
    ]), 16, 0.0045, 6, false),
    alloyMat
  );
  const hoseR = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3( 0.23, 0.014, -0.008),
      new THREE.Vector3( 0.14, -0.04, -0.11),
      new THREE.Vector3( 0.03, -0.12, -0.09),
      new THREE.Vector3(-0.01, -0.19, -0.02)
    ]), 16, 0.0045, 6, false),
    alloyMat
  );
  forkPivot.add(hoseL, hoseR);

  // 6) Dual-Crown Downhill Fork + Kashima-Gold Stanchions + Mudguard
  const upperCrown = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.024, 0.072), alloyMat);
  upperCrown.position.set(0, -0.052, -0.032);
  forkPivot.add(upperCrown);

  const lowerCrown = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.028, 0.074), alloyMat);
  lowerCrown.position.set(0, -0.145, -0.068);
  forkPivot.add(lowerCrown);

  const forkSuspension = new THREE.Group();
  forkPivot.add(forkSuspension);

  for (const sx of [-0.082, 0.082]) {
    // Upper Kashima gold stanchion tube
    const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.34, 14), kashimaMat);
    stanchion.position.set(sx, -0.18, -0.095);
    stanchion.rotation.x = 0.42;
    forkPivot.add(stanchion);

    // Lower alloy slider leg
    const lowerLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.023, 0.28, 14), alloyMat);
    lowerLeg.position.set(sx, -0.27, -0.20);
    lowerLeg.rotation.x = 0.42;
    forkSuspension.add(lowerLeg);
  }

  // Carbon front mudguard fender peeking above knobby tire
  const mudguard = new THREE.Mesh(
    new THREE.BoxGeometry(0.115, 0.012, 0.22),
    carbonMat
  );
  mudguard.position.set(0, -0.082, -0.24);
  mudguard.rotation.x = 0.32;
  forkSuspension.add(mudguard);

  // 7) High-Detail Spinning Front Wheel (with 36 3D molded tire lugs, spokes, rotor!)
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(0, -0.20, -0.42);
  forkSuspension.add(wheelPivot);

  const W_R = 0.295;
  const tireCarcass = new THREE.Mesh(new THREE.TorusGeometry(W_R, 0.046, 14, 36), tireMat);
  tireCarcass.rotation.y = Math.PI * 0.5;
  wheelPivot.add(tireCarcass);

  const alloyRim = new THREE.Mesh(new THREE.TorusGeometry(W_R - 0.046, 0.016, 10, 36), rimMat);
  alloyRim.rotation.y = Math.PI * 0.5;
  wheelPivot.add(alloyRim);

  // 36 molded rubber tread knobs (dusty slate rubber so spin reads crisply!)
  const knobGeo = new THREE.BoxGeometry(0.032, 0.018, 0.024);
  const knobMat = new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.62, metalness: 0.10 });
  const knobs = new THREE.InstancedMesh(knobGeo, knobMat, 36);
  const kd = new THREE.Object3D();
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const rr = W_R + 0.042;
    const xOff = (i % 3 === 0) ? 0 : (i % 3 === 1 ? -0.026 : 0.026);
    kd.position.set(xOff, Math.cos(a) * rr, Math.sin(a) * rr);
    kd.rotation.set(-a, 0, 0);
    kd.updateMatrix();
    knobs.setMatrixAt(i, kd.matrix);
  }
  knobs.instanceMatrix.needsUpdate = true;
  wheelPivot.add(knobs);

  // Anodized Red Hub + Perforated Disc Rotor + Crossed Stainless Spokes
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.115, 14), redCncMat);
  hub.rotation.z = Math.PI * 0.5;
  wheelPivot.add(hub);

  const discRotor = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.004, 24), steelMat);
  discRotor.rotation.z = Math.PI * 0.5;
  discRotor.position.x = -0.056;
  wheelPivot.add(discRotor);

  const spokeGeo = new THREE.CylinderGeometry(0.0018, 0.0018, (W_R - 0.048) * 2, 4);
  for (let i = 0; i < 12; i++) {
    const sp = new THREE.Mesh(spokeGeo, steelMat);
    sp.rotation.x = (i / 12) * Math.PI;
    sp.position.x = (i % 2 === 0 ? -0.024 : 0.024);
    wheelPivot.add(sp);
  }

  // 8) Sculpted Rider Arms (UCI Rainbow Cuff Jersey) & Tactical Armored Gloves
  const fingerIndexL = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.042, 4, 8), gloveDarkMat);
  fingerIndexL.position.set(-0.30, 0.018, -0.028);
  fingerIndexL.rotation.x = Math.PI * 0.45;
  forkPivot.add(fingerIndexL);

  const fingerIndexR = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.042, 4, 8), gloveDarkMat);
  fingerIndexR.position.set(0.30, 0.018, -0.028);
  fingerIndexR.rotation.x = Math.PI * 0.45;
  forkPivot.add(fingerIndexR);

  for (const side of [-1, 1]) {
    const handGrp = new THREE.Group();
    handGrp.position.set(side * 0.368, 0.032, 0.052);
    handGrp.rotation.y = side * -0.22;

    // Smooth sculpted organic palm & back of hand
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), gloveDarkMat);
    palm.scale.set(1.06, 0.48, 0.85);
    palm.position.set(0, 0.016, 0.020);
    handGrp.add(palm);

    // Wrist closure strap with color accent
    const wristStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.041, 0.032, 14), side < 0 ? accentLMat : accentRMat);
    wristStrap.rotation.x = Math.PI * 0.5;
    wristStrap.scale.set(1.22, 1.0, 0.68);
    wristStrap.position.set(0, 0.014, 0.058);
    handGrp.add(wristStrap);

    // Molded rounded knuckle armor ridge
    const knuckle = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.068, 5, 8), knuckleMat);
    knuckle.rotation.z = Math.PI * 0.5;
    knuckle.position.set(0, 0.034, -0.008);
    handGrp.add(knuckle);

    // Wrapped fingers gripping handlebar
    for (let f = -1; f <= 1; f++) {
      const fing = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.042, 4, 8), gloveDarkMat);
      fing.position.set(f * 0.024, 0.004, -0.024);
      fing.rotation.x = Math.PI * 0.35;
      handGrp.add(fing);
    }

    // Lofted organic forearm extending smoothly toward rider shoulders
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.01, 0.012, 0.05),
      new THREE.Vector3(side * 0.07, -0.015, 0.22),
      new THREE.Vector3(side * 0.14, -0.05, 0.42)
    ]);
    const forearm = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 14, 0.044, 12, false), jerseyMat);
    handGrp.add(forearm);

    forkPivot.add(handGrp);
  }

  function resize(w, h) {
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  function syncTheme(th, envTex) {
    scene.environment = envTex;
    sun.color.setHex(th.sunColor);
    sun.intensity = th.sunIntensity * 0.85;
    sun.position.set(th.sunDir.x * 6, Math.max(2.5, th.sunDir.y * 6), Math.max(1.5, -th.sunDir.z * 5));
    hemi.color.setHex(th.hemiSky);
    hemi.groundColor.setHex(th.hemiGround);
  }

  function update(state, effectivePedal, braking, dt, isStairs) {
    // Support legacy call signature update(state, keys, dt, isStairs) just in case
    if (typeof effectivePedal === 'object' && effectivePedal !== null) {
      isStairs = dt;
      dt = braking;
      braking = effectivePedal.down ? 1 : 0;
      effectivePedal = effectivePedal.up ? 1 : 0;
    } else {
      braking = braking ? 1 : 0;
      effectivePedal = effectivePedal ? 1 : 0;
    }

    const pedaling = (effectivePedal && state.mode === 'racing' && state.h < 0.06) ? 1 : 0;

    // Suspension bounce + realistic cobblestone/stair micro-chatter + wall scrape rattle
    const vib = (state.mode === 'racing' && state.h < 0.06)
      ? (isStairs ? Math.sin(state.s * 7.5) * 0.018 : Math.sin(state.s * 2.8) * 0.005)
      : 0;
    const swayX = Math.sin(state.pedalPhase) * 0.022 * pedaling;
    const swayY = Math.abs(Math.cos(state.pedalPhase)) * 0.012 * pedaling;
    const wallGrind = state.wallGrind || 0;
    const wallBuzz = wallGrind > 0.08 ? Math.sin((state.time || 0) * 65) * wallGrind * 0.045 : 0;
    const landingPitch = state.landingPitch || 0;

    root.position.set(swayX, -0.34 - state.forkComp * 0.18 + swayY + vib, -0.56);
    root.rotation.set(
      -0.18 + landingPitch + (state.vertVel > 0 ? Math.min(0.22, state.vertVel * 0.032) : Math.max(-0.08, state.vertVel * 0.015)),
      0,
      -state.steer * 0.13 + swayX * 1.4 + wallBuzz * 0.6
    );

    // Steering counter-turn + scrape rattle
    forkPivot.rotation.y = -state.steer * 0.28 + wallBuzz;

    // Suspension travel & wheel spin
    forkSuspension.position.y = state.forkComp * 0.22 + vib * 0.6;
    wheelPivot.rotation.x = -state.wheelRot;

    // Hydraulic brake lever squeeze + index fingers flexing
    const squeeze = braking * 0.28;
    leverL.rotation.y = -squeeze;
    leverR.rotation.y = squeeze;
    fingerIndexL.position.z = -0.028 + braking * 0.016;
    fingerIndexR.position.z = -0.028 + braking * 0.016;
  }

  return { scene, camera, resize, syncTheme, update };
}
