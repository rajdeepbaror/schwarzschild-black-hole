# Schwarzschild Spacetime — Null Geodesic Black Hole Renderer

**Live Demo:** [https://rajdeepbaror.github.io/schwarzschild-black-hole/](https://rajdeepbaror.github.io/schwarzschild-black-hole/)

A real-time 3D Schwarzschild black hole renderer built with Vite, TypeScript, Three.js, and a full-screen custom GLSL fragment shader integrating relativistic null geodesics.

## Physics & Rendering

- **RK4 Null Geodesic Integration**: Traces rays in curved Schwarzschild spacetime using adaptive 4th-order Runge-Kutta integration ($\ddot{\vec{x}} = -\frac{3}{2} r_s b^2 \frac{\vec{x}}{|\vec{x}|^5}$) initialized in the camera's local static Schwarzschild observer frame, resolving the event horizon ($r = r_s$), photon sphere ($r = 1.5\,r_s$), and lensed primary/secondary accretion disk arches.
- **Volumetric Accretion Disk**: Evaluates 3D simplex FBM plasma with dual-phase differential Keplerian shear ($\omega \propto r^{-3/2}$), ISCO-peaked radial profile ($r_{\text{ISCO}} = 3\,r_s$), Planckian blackbody color mapping, gravitational redshift, and relativistic Doppler beaming.
- **Lensed Deep-Space Sky**: Procedural cube-projected starfield, tilted Milky Way dust band, and a toggleable $15^\circ$ celestial wireframe grid sampled at each escaping ray's final exit direction.
- **Multi-Pass HDR Post-Processing**: Renders to a `HalfFloatType` buffer (`UnsignedByteType` fallback when unsupported), applies 5-mip `UnrealBloomPass`, and resolves through `OutputPass` with `AgXToneMapping`.

## Controls & Shortcuts

- **Orbit / Zoom**: Left-drag (or 1-finger touch) to orbit, scroll (or pinch) to zoom with dynamic clamping outside $r_s$.
- **Bottom-Left Instrument Drawer**: Click `+ INSTRUMENT` (or press `H`) to adjust:
  - **Camera Presets**: `EDGE-ON` (`1`), `POLAR` (`2`), `CLOSE ORBIT` (`3`)
  - **Black Hole Mass** (`0.50` – `2.20 M₀`)
  - **Disk Inclination** (`-85°` – `+85°`)
  - **Doppler / Spin** (`0.00×` – `2.00×`)
  - **Exposure** (`0.40` – `2.40 EV`)
  - **Lensing Wireframe Grid** (`G`)

## Local Development

```bash
npm install
npm run dev
```

Build production assets to `dist/`:

```bash
npm run build
```

## Deployment

Pushes to `main` automatically build and publish `./dist` to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).
