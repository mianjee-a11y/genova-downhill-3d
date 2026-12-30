# GENOVA DOWNHILL — Porto 27 (3D Urban MTB Racing)

High-speed 3D first-person urban downhill mountain bike racing built with **Three.js r188**, **WebGL2 PBR procedural textures** (heightfield-to-Sobel normal & roughness maps), **PMREM IBL reflections**, **2048×2048 soft shadows**, **GoPro radial motion blur + ACES Filmic post-processing**, and a **procedural Web Audio sound engine**.

## Play Live
Open the live GitHub Pages deployment at:
https://mianjee-a11y.github.io/genova-downhill-3d/

## Controls
- **W / ↑** — Pedal & Drop In
- **A / D** or **← / →** — Steer
- **S / ↓** — Brake
- **Space** — Bunny Hop / Jump
- **R** — Instant Retry
- **Pad** button — Mobile Touch Controls

## Local Development
```bash
npm install
npm run dev
```

## Build Single-File Bundle
```bash
npm run build
cp dist/index.html docs/index.html
```
