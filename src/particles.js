import * as THREE from 'three';

// Lightweight 3D particle system for landing dust, wall sparks & finish confetti
export function createParticles(scene, maxCount = 260) {
  const pos = new Float32Array(maxCount * 3);
  const col = new Float32Array(maxCount * 3);
  const vel = new Float32Array(maxCount * 3);
  const life = new Float32Array(maxCount);

  for (let i = 0; i < maxCount; i++) {
    pos[i * 3 + 1] = -9999;
    life[i] = 0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.16,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;

  function emit(x, y, z, vx, vy, vz, r, g, b, ttl = 0.6) {
    const i = cursor;
    cursor = (cursor + 1) % maxCount;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
    col[i * 3] = r;
    col[i * 3 + 1] = g;
    col[i * 3 + 2] = b;
    life[i] = ttl;
  }

  function burstDust(x, y, z, count = 12) {
    for (let i = 0; i < count; i++) {
      emit(
        x + (Math.random() - 0.5) * 0.6,
        y + 0.15,
        z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * 2.5,
        0.8 + Math.random() * 1.8,
        (Math.random() - 0.5) * 2.5,
        0.78, 0.72, 0.62, 0.55 + Math.random() * 0.35
      );
    }
  }

  function burstSparks(x, y, z, count = 16) {
    for (let i = 0; i < count; i++) {
      emit(
        x, y + 0.5, z,
        (Math.random() - 0.5) * 5.0,
        1.5 + Math.random() * 3.5,
        (Math.random() - 0.5) * 5.0,
        1.0, 0.65 + Math.random() * 0.3, 0.18, 0.35 + Math.random() * 0.25
      );
    }
  }

  function burstConfetti(x, y, z, count = 70) {
    const palette = [[0.95,0.78,0.12],[0.88,0.2,0.18],[0.15,0.68,0.34],[0.95,0.95,0.98],[0.2,0.48,0.92]];
    for (let i = 0; i < count; i++) {
      const c = palette[i % palette.length];
      emit(
        x + (Math.random() - 0.5) * 4.5,
        y + 3.2 + Math.random() * 1.5,
        z + (Math.random() - 0.5) * 2.5,
        (Math.random() - 0.5) * 4.5,
        2.0 + Math.random() * 4.0,
        (Math.random() - 0.5) * 4.5,
        c[0], c[1], c[2], 2.2 + Math.random() * 1.2
      );
    }
  }

  function update(dt) {
    let any = false;
    for (let i = 0; i < maxCount; i++) {
      if (life[i] <= 0) continue;
      any = true;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[i * 3 + 1] = -9999;
        continue;
      }
      vel[i * 3 + 1] -= 9.8 * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    if (any) geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }

  return { burstDust, burstSparks, burstConfetti, update };
}
