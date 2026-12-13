import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import vertexShader from '../shaders/blackHole.vert.glsl?raw';
import fragmentShader from '../shaders/blackHole.frag.glsl?raw';

export type CameraPresetId = 'edge-on' | 'polar' | 'close-orbit';

export interface SimulationParams {
  mass: number;
  inclinationDeg: number;
  dopplerIntensity: number;
  exposure: number;
  showGrid: boolean;
}

export interface TelemetrySnapshot {
  fps: number;
  rs: number;
  rPhoton: number;
  rIsco: number;
  cameraRadiusRs: number;
  activePreset: CameraPresetId | null;
}

interface CameraTransition {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  elapsed: number;
  duration: number;
}

export class BlackHoleRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly material: THREE.ShaderMaterial;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;

  private readonly params: SimulationParams = {
    mass: 1.0,
    inclinationDeg: 0.0,
    dopplerIntensity: 1.0,
    exposure: 1.0,
    showGrid: false,
  };

  private readonly basisRight = new THREE.Vector3();
  private readonly basisUp = new THREE.Vector3();
  private readonly basisBack = new THREE.Vector3();
  private readonly basisForward = new THREE.Vector3();
  private readonly diskRotMatrix = new THREE.Matrix3();
  private readonly invDiskRotMatrix = new THREE.Matrix3();

  private activePreset: CameraPresetId | null = 'edge-on';
  private transition: CameraTransition | null = null;
  private rafId = 0;
  private lastTimestamp = 0;
  private simTime = 0;
  private fpsAccumTime = 0;
  private fpsFrameCount = 0;
  private currentFps = 60;
  private renderScale = 1.0;
  private lowFpsStreak = 0;
  private onTelemetry?: (snapshot: TelemetrySnapshot) => void;

  constructor(canvas: HTMLCanvasElement, onTelemetry?: (snapshot: TelemetrySnapshot) => void) {
    this.canvas = canvas;
    this.onTelemetry = onTelemetry;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = this.params.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();

    // PerspectiveCamera drives OrbitControls damping while shader renders full-screen geodesics
    this.camera = new THREE.PerspectiveCamera(48, width / Math.max(height, 1), 0.1, 200);
    this.camera.position.copy(this.getPresetPosition('edge-on'));

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.85;
    this.controls.target.set(0, 0, 0);
    this.controls.maxDistance = 68.0;
    this.syncZoomLimits();
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.transition = null;
      this.activePreset = null;
    });

    this.updateDiskMatrices();

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(width * dpr, height * dpr) },
        uCameraPos: { value: new THREE.Vector3().copy(this.camera.position) },
        uCameraForward: { value: new THREE.Vector3(0, 0, -1) },
        uCameraRight: { value: new THREE.Vector3(1, 0, 0) },
        uCameraUp: { value: new THREE.Vector3(0, 1, 0) },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) },
        uAspect: { value: this.camera.aspect },
        uMass: { value: this.params.mass },
        uDiskRot: { value: this.diskRotMatrix },
        uInvDiskRot: { value: this.invDiskRotMatrix },
        uDopplerIntensity: { value: this.params.dopplerIntensity },
        uShowGrid: { value: this.params.showGrid ? 1.0 : 0.0 },
      },
    });

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const quadMesh = new THREE.Mesh(quadGeo, this.material);
    quadMesh.frustumCulled = false;
    this.scene.add(quadMesh);

    // HalfFloat HDR render target preserves photon ring & inner disk intensity > 1.0 before bloom
    const gl = this.renderer.getContext();
    const supportsHalfFloatFbo =
      this.renderer.capabilities.isWebGL2
        ? Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
        : Boolean(gl.getExtension('EXT_color_buffer_half_float'));

    const hdrTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * dpr)),
      Math.max(1, Math.floor(height * dpr)),
      {
        type: supportsHalfFloatFbo ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      }
    );

    this.composer = new EffectComposer(this.renderer, hdrTarget);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.26, // strength: subtle luminous glow around photon ring & hot inner arc
      0.24, // radius: tight halo so black hole shadow remains pitch black
      1.15  // HDR threshold: main disk stays crisp while photon ring & inner core glow
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    window.addEventListener('resize', this.handleResize);
  }

  public start(): void {
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.animate);
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.material.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }

  public getParams(): SimulationParams {
    return { ...this.params };
  }

  public setMass(mass: number): void {
    this.params.mass = THREE.MathUtils.clamp(mass, 0.5, 2.2);
    this.material.uniforms.uMass.value = this.params.mass;
    this.syncZoomLimits();
  }

  public setInclinationDeg(deg: number): void {
    this.params.inclinationDeg = THREE.MathUtils.clamp(deg, -85, 85);
    this.updateDiskMatrices();
  }

  public setDopplerIntensity(intensity: number): void {
    this.params.dopplerIntensity = THREE.MathUtils.clamp(intensity, 0.0, 2.0);
    this.material.uniforms.uDopplerIntensity.value = this.params.dopplerIntensity;
  }

  public setExposure(exposure: number): void {
    this.params.exposure = THREE.MathUtils.clamp(exposure, 0.4, 2.4);
    this.renderer.toneMappingExposure = this.params.exposure;
  }

  public setShowGrid(show: boolean): void {
    this.params.showGrid = show;
    this.material.uniforms.uShowGrid.value = show ? 1.0 : 0.0;
  }

  public getActivePreset(): CameraPresetId | null {
    return this.activePreset;
  }

  public setCameraPreset(preset: CameraPresetId): void {
    this.activePreset = preset;
    const endPos = this.getPresetPosition(preset);
    this.transition = {
      startPos: this.camera.position.clone(),
      endPos,
      elapsed: 0,
      duration: 0.9,
    };
  }

  public getTelemetry(): TelemetrySnapshot {
    const rs = 2.0 * this.params.mass;
    return {
      fps: this.currentFps,
      rs,
      rPhoton: 1.5 * rs,
      rIsco: 3.0 * rs,
      cameraRadiusRs: this.camera.position.length() / rs,
      activePreset: this.activePreset,
    };
  }

  private getPresetPosition(preset: CameraPresetId): THREE.Vector3 {
    const rs = 2.0 * this.params.mass;
    switch (preset) {
      case 'edge-on':
        // Slight 3.8 deg elevation reveals front crossing + lensed upper/lower arches
        return new THREE.Vector3(0, 0.72 * rs, 11.2 * rs);
      case 'polar':
        // Near-polar vantage avoids gimbal pole while showcasing full circular rings
        return new THREE.Vector3(0, 11.4 * rs, 1.15 * rs);
      case 'close-orbit':
        // Grazing orbit just outside ISCO (3.35 r_s) where lensing and Doppler shear dominate
        return new THREE.Vector3(2.15 * rs, 0.48 * rs, 2.52 * rs);
    }
  }

  private syncZoomLimits(): void {
    const rs = 2.0 * this.params.mass;
    const minDist = 1.28 * rs;
    this.controls.minDistance = minDist;
    // Prevent camera from clipping inside r_s if Mass increases dynamically
    const currentDist = this.camera.position.length();
    if (currentDist < minDist && currentDist > 1e-5) {
      this.camera.position.setLength(minDist);
    }
  }

  private updateDiskMatrices(): void {
    const rad = THREE.MathUtils.degToRad(this.params.inclinationDeg);
    const c = Math.cos(rad);
    const s = Math.sin(rad);

    // Rotation around world X axis
    this.diskRotMatrix.set(
      1, 0, 0,
      0, c, -s,
      0, s, c
    );
    this.invDiskRotMatrix.copy(this.diskRotMatrix).transpose();
  }

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 1.25);
    const effectiveDpr = baseDpr * this.renderScale;

    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(effectiveDpr);
    this.renderer.setSize(width, height, false);

    this.composer.setPixelRatio(effectiveDpr);
    this.composer.setSize(width, height);

    this.material.uniforms.uResolution.value.set(width * effectiveDpr, height * effectiveDpr);
    this.material.uniforms.uAspect.value = this.camera.aspect;
    this.material.uniforms.uTanHalfFov.value = Math.tan(
      THREE.MathUtils.degToRad(this.camera.fov * 0.5)
    );
  };

  private readonly animate = (now: number): void => {
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min((now - this.lastTimestamp) * 0.001, 0.05);
    this.lastTimestamp = now;
    this.simTime += dt;

    // Smooth spherical-like interpolation for camera presets
    if (this.transition) {
      this.transition.elapsed += dt;
      const rawT = Math.min(this.transition.elapsed / this.transition.duration, 1.0);
      const ease = 1.0 - Math.pow(1.0 - rawT, 3.0);

      const startDir = this.transition.startPos.clone().normalize();
      const endDir = this.transition.endPos.clone().normalize();
      const startLen = this.transition.startPos.length();
      const endLen = this.transition.endPos.length();

      // Slerp-equivalent unit vector interpolation (safe even near 180 deg)
      const qStart = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), startDir);
      const qEnd = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), endDir);
      const qInterp = qStart.slerp(qEnd, ease);
      const interpDir = new THREE.Vector3(0, 0, 1).applyQuaternion(qInterp);
      const interpLen = THREE.MathUtils.lerp(startLen, endLen, ease);

      this.camera.position.copy(interpDir.multiplyScalar(interpLen));
      if (rawT >= 1.0) {
        this.transition = null;
      }
    }

    this.controls.update();
    this.syncZoomLimits();
    this.camera.updateMatrixWorld();

    // Extract orthonormal camera frame directly from matrixWorld (zero polar singularity)
    this.camera.matrixWorld.extractBasis(this.basisRight, this.basisUp, this.basisBack);
    this.basisForward.copy(this.basisBack).negate().normalize();

    this.material.uniforms.uTime.value = this.simTime;
    this.material.uniforms.uCameraPos.value.copy(this.camera.position);
    this.material.uniforms.uCameraForward.value.copy(this.basisForward);
    this.material.uniforms.uCameraRight.value.copy(this.basisRight).normalize();
    this.material.uniforms.uCameraUp.value.copy(this.basisUp).normalize();

    this.composer.render();

    // Compute smoothed FPS telemetry (~3 Hz UI refresh) + adaptive quality governor for 60 FPS
    this.fpsAccumTime += dt;
    this.fpsFrameCount += 1;
    if (this.fpsAccumTime >= 0.35) {
      this.currentFps = Math.round(this.fpsFrameCount / this.fpsAccumTime);
      this.fpsAccumTime = 0;
      this.fpsFrameCount = 0;

      if (this.currentFps < 52 && this.renderScale > 0.68) {
        this.lowFpsStreak += 1;
        if (this.lowFpsStreak >= 2) {
          this.renderScale = Math.max(0.68, this.renderScale - 0.12);
          this.lowFpsStreak = 0;
          this.handleResize();
        }
      } else {
        this.lowFpsStreak = 0;
      }

      this.onTelemetry?.(this.getTelemetry());
    }
  };
}
