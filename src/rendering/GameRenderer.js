import * as THREE from 'three';
import { createArena } from './ArenaRenderer.js';
import { createEnvironment } from './Environment.js';
import { createCarView, resetCarView, updateCarView } from './CarView.js';
import { Effects } from './Effects.js';
import { CameraRig } from './CameraRig.js';
import { GAME_FEEL } from '../config.js';

/**
 * Owns the Three.js scene and turns physics/game state into pixels.
 * Gameplay code never touches Three.js directly.
 */
export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#12072f');
    this.scene.fog = new THREE.Fog(0x140a36, 64, 160);

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 420);
    this.cameraRig = new CameraRig(this.camera);

    this._addLights();

    this.arena = createArena();
    this.scene.add(this.arena);

    this.environment = createEnvironment();
    this.scene.add(this.environment.group);

    this.effects = new Effects(this.scene);
    this.carViews = new Map();

    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(canvas.parentElement ?? document.body);
    this.resize();
  }

  _addLights() {
    const hemi = new THREE.HemisphereLight(0xd4ddff, 0x421878, 1.35);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff0d2, 2.7);
    sun.position.set(15, 33, 17);
    sun.target.position.set(0, 1.5, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 85;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun);
    this.scene.add(sun.target);

    const fill = new THREE.DirectionalLight(0x6c8cff, 0.95);
    fill.position.set(-20, 13, -16);
    fill.target.position.set(0, 1.5, 0);
    this.scene.add(fill);
    this.scene.add(fill.target);
  }

  addCar(playerDef) {
    const view = createCarView(playerDef);
    this.carViews.set(playerDef.id, view);
    this.scene.add(view.root);
    return view;
  }

  resetCars(vehicles) {
    for (const vehicle of vehicles) {
      const view = this.carViews.get(vehicle.id);
      if (!view) continue;
      resetCarView(view);
      // Cars outside the active roster stay parked and hidden.
      view.root.visible = vehicle.active !== false;
    }
    this.cameraRig.trauma = 0;
    this.cameraRig.clearFocus();
  }

  /** Juice for grabbing the centre boost: pad flash + subtle FOV punch. */
  pulseBoost() {
    this.arena.userData.pulse?.(1);
    this.cameraRig.addFovKick(3.4);
  }

  /** Brief push-in on the car that just fell for the winning knockout. */
  focusKnockout(vehicle, duration = GAME_FEEL.KNOCKOUT_ZOOM) {
    this.cameraRig.focusOn(vehicle, duration);
  }

  getDebugState() {
    return {
      mode: this.cameraRig.mode,
      focus: this.cameraRig.focusVehicle?.id ?? null,
      focusStrength: this.cameraRig._focusStrength,
      time: this.cameraRig.time,
      pos: this.cameraRig.pos.toArray(),
      target: this.cameraRig.target.toArray(),
      fov: this.cameraRig.fov,
    };
  }

  resize() {
    const parent = this.canvas.parentElement ?? document.body;
    const width = Math.max(1, parent.clientWidth || window.innerWidth);
    const height = Math.max(1, parent.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setCameraMode(mode) {
    this.cameraRig.setMode(mode);
  }

  addShake(amount) {
    this.cameraRig.addShake(amount);
  }

  emitBurst(point, palette, count, power = 0.5, upward = 5) {
    this.effects.emit(point, palette, count, power, upward);
  }

  clearEffects() {
    this.effects.clear();
  }

  render(dt, context) {
    const { vehicles, winnerPosition = null } = context;

    for (const vehicle of vehicles) {
      const view = this.carViews.get(vehicle.id);
      if (view) updateCarView(view, vehicle, dt);
    }

    this.environment.update(dt);
    this.arena.userData.update?.(dt);
    this.effects.update(dt);

    const aspect = this.camera.aspect;
    this.cameraRig.update(dt, aspect, vehicles, winnerPosition);
    this.renderer.render(this.scene, this.camera);
  }

  /** Re-render without advancing simulation (used after a resize while paused). */
  renderFrameOnly(context) {
    this.render(0, context);
  }
}
