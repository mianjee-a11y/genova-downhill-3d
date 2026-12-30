import * as THREE from 'three';

// =========================================================================
// CUSTOM WEBGL2 POST-PROCESSING PIPELINE
// - Offscreen HalfFloat MSAA render target for worldScene
// - GoPro Radial Speed Motion Blur (edges blur at >45 km/h while center stays crisp!)
// - Soft highlight bloom + subtle chromatic aberration
// - ACES Filmic Tone Mapping + linear-to-sRGB gamma
// - Subtle film grain, vignette, damage flash & wipeout desaturation
// =========================================================================
export function createPostFX(renderer, initialWidth, initialHeight) {
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const rtParams = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false,
    samples: isWebGL2 ? 4 : 0
  };

  let worldRT = new THREE.WebGLRenderTarget(initialWidth, initialHeight, rtParams);

  const fsScene = new THREE.Scene();
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const fsMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: worldRT.texture },
      uResolution: { value: new THREE.Vector2(initialWidth, initialHeight) },
      uSpeedNorm: { value: 0 },
      uExposure: { value: 1.05 },
      uShake: { value: 0 },
      uDamage: { value: 0 },
      uDesat: { value: 0 },
      uTime: { value: 0 },
      uQuality: { value: 1 } // 1 = Ultra (full radial blur + bloom), 0 = High (lighter)
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform vec2 uResolution;
      uniform float uSpeedNorm;
      uniform float uExposure;
      uniform float uShake;
      uniform float uDamage;
      uniform float uDesat;
      uniform float uTime;
      uniform float uQuality;

      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
      }

      void main() {
        vec2 center = vec2(0.5);
        vec2 dir = vUv - center;
        float dist = length(dir);

        // Chromatic aberration scales subtly with speed & impacts
        float caAmt = (uSpeedNorm * 0.0022 + uShake * 0.008) * smoothstep(0.18, 0.72, dist);
        vec2 caOff = normalize(dir + 0.0001) * caAmt;

        vec3 col;
        if (uQuality > 0.5 && uSpeedNorm > 0.05) {
          // GoPro radial motion blur weighted toward edges!
          float blurStrength = uSpeedNorm * 0.028 * smoothstep(0.12, 0.75, dist);
          vec3 acc = vec3(0.0);
          float wSum = 0.0;
          for (int i = 0; i < 8; i++) {
            float fi = float(i) / 7.0;
            vec2 sampleUv = clamp(vUv - dir * fi * blurStrength, vec2(0.001), vec2(0.999));
            float w = 1.0 - fi * 0.45;
            if (i == 0) {
              acc.r += texture2D(tDiffuse, clamp(sampleUv + caOff, vec2(0.001), vec2(0.999))).r * w;
              acc.g += texture2D(tDiffuse, sampleUv).g * w;
              acc.b += texture2D(tDiffuse, clamp(sampleUv - caOff, vec2(0.001), vec2(0.999))).b * w;
            } else {
              acc += texture2D(tDiffuse, sampleUv).rgb * w;
            }
            wSum += w;
          }
          col = acc / wSum;
        } else {
          col.r = texture2D(tDiffuse, clamp(vUv + caOff, vec2(0.001), vec2(0.999))).r;
          col.g = texture2D(tDiffuse, vUv).g;
          col.b = texture2D(tDiffuse, clamp(vUv - caOff, vec2(0.001), vec2(0.999))).b;
        }

        // Soft highlight bloom (5-tap bright threshold glow)
        if (uQuality > 0.5) {
          vec2 px = 2.6 / uResolution;
          vec3 bloom = vec3(0.0);
          vec3 s1 = texture2D(tDiffuse, vUv + vec2(px.x, px.y)).rgb;
          vec3 s2 = texture2D(tDiffuse, vUv + vec2(-px.x, px.y)).rgb;
          vec3 s3 = texture2D(tDiffuse, vUv + vec2(px.x, -px.y)).rgb;
          vec3 s4 = texture2D(tDiffuse, vUv + vec2(-px.x, -px.y)).rgb;
          bloom = (s1 + s2 + s3 + s4) * 0.25;
          float lum = dot(bloom, vec3(0.2126, 0.7152, 0.0722));
          col += bloom * smoothstep(0.88, 2.2, lum) * 0.24;
        }

        // ACES Filmic Tone Mapping + Gamma
        col = acesFilm(col * uExposure);
        col = pow(col, vec3(1.0 / 2.2));

        // Wipeout desaturation
        float gray = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(gray) * 0.85, uDesat);

        // Subtle cinematic vignette
        float vig = smoothstep(0.92, 0.34, dist * 1.15);
        col *= mix(0.68, 1.0, vig);

        // Damage red edge flash
        float edgeMask = smoothstep(0.25, 0.75, dist);
        col = mix(col, vec3(0.92, 0.14, 0.12), uDamage * (0.28 + edgeMask * 0.55));

        // Ultra-subtle film grain
        float grain = (hash(vUv * uResolution + fract(uTime * 13.7)) - 0.5) * 0.018;
        col += grain;

        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
      }
    `
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), fsMat);
  fsScene.add(quad);

  function setSize(w, h) {
    worldRT.dispose();
    worldRT = new THREE.WebGLRenderTarget(w, h, rtParams);
    fsMat.uniforms.tDiffuse.value = worldRT.texture;
    fsMat.uniforms.uResolution.value.set(w, h);
  }

  function render(worldScene, worldCam, bikeRig, params) {
    // Pass 1: World scene into offscreen RT (linear HDR, no tone mapping yet)
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(worldRT);
    renderer.clear();
    renderer.render(worldScene, worldCam);

    // Pass 2: Full-screen composite pass (Motion Blur + Bloom + ACES + Gamma + FX)
    fsMat.uniforms.uSpeedNorm.value = params.speedNorm;
    fsMat.uniforms.uExposure.value = params.exposure;
    fsMat.uniforms.uShake.value = params.shake;
    fsMat.uniforms.uDamage.value = params.damage;
    fsMat.uniforms.uDesat.value = params.desat;
    fsMat.uniforms.uTime.value = params.time;
    fsMat.uniforms.uQuality.value = params.ultra ? 1.0 : 0.0;

    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(fsScene, fsCam);

    // Pass 3: Crisp First-Person Bike Rig rendered directly on top!
    if (params.showBike) {
      renderer.clearDepth();
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = params.exposure * 0.96;
      renderer.autoClear = false;
      renderer.render(bikeRig.scene, bikeRig.camera);
      renderer.autoClear = true;
    }
  }

  return { setSize, render };
}
