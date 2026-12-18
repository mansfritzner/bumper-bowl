import * as THREE from 'three';
import { clamp, lerp, smoothstep01 } from '../arena/profile.js';
import { GAME_FEEL } from '../config.js';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Hybrid arcade camera.
 *  - menu: low, slow swaying showcase angle
 *  - game: elevated broadcast view that always frames the whole bowl and
 *          drifts subtly towards the surviving cars; briefly pushes in on the
 *          falling car after the round-winning knockout
 *  - results: continuous orbit around the bowl / champion
 * All changes are smoothed, with optional impact shake on top.
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'menu';
    this.time = 0;
    this.trauma = 0;

    this.pos = new THREE.Vector3(6, 12.6, 34);
    this.target = new THREE.Vector3(0, 2.4, 0);
    this.fov = 42;
    this.fovKick = 0;
    this.initialized = false;

    this.focusVehicle = null;
    this.focusElapsed = 0;
    this.focusDuration = 0;
    this._focusStrength = 0;
    this._desiredFov = 42;
    this._resultsStartTime = 0;

    this._desiredPos = new THREE.Vector3();
    this._desiredTarget = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
  }

  addShake(amount) {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  /** Brief FOV punch used when a car grabs the centre boost. */
  addFovKick(amount) {
    this.fovKick = Math.min(6, this.fovKick + amount);
  }

  setMode(mode) {
    if (mode !== this.mode) {
      this.mode = mode;
      if (mode === 'results') this._resultsStartTime = this.time;
      if (mode !== 'game') this.clearFocus();
    }
  }

  /** Push in on `vehicle` for `duration` seconds of real time. */
  focusOn(vehicle, duration = GAME_FEEL.KNOCKOUT_ZOOM) {
    if (!vehicle) return;
    this.focusVehicle = vehicle;
    this.focusElapsed = 0;
    this.focusDuration = Math.max(0.05, Number(duration) || GAME_FEEL.KNOCKOUT_ZOOM);
    this._focusStrength = 0;
  }

  clearFocus() {
    this.focusVehicle = null;
    this.focusElapsed = 0;
    this.focusDuration = 0;
    this._focusStrength = 0;
  }

  _updateFocus(dt) {
    if (!this.focusVehicle || this.mode !== 'game') {
      this._focusStrength = 0;
      return;
    }
    this.focusElapsed += dt;
    const t = this.focusElapsed / this.focusDuration;
    if (t >= 1) {
      this.clearFocus();
      return;
    }
    const easeIn = smoothstep01(clamp(t / 0.16, 0, 1));
    const easeOut = 1 - smoothstep01(clamp((t - 0.68) / 0.32, 0, 1));
    this._focusStrength = easeIn * easeOut;
  }

  _computeDesired(aspect, cars, winner) {
    const fit = clamp(1.62 / Math.max(aspect, 0.75), 1.0, 1.75);
    const pos = this._desiredPos;
    const target = this._desiredTarget;
    this._desiredFov = 40;

    if (this.mode === 'menu') {
      const angle = 0.2 + Math.sin(this.time * 0.14) * 0.17;
      const radius = 34.5 * fit;
      const height = 12.8 * fit;
      target.set(0, 2.6, 0);
      pos.set(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
      this._desiredFov = 42;
      return fit;
    }

    // Average position of the cars still in the bowl.
    let mx = 0;
    let mz = 0;
    let count = 0;
    for (const car of cars) {
      if (car.eliminated) continue;
      const p = car.getPosition();
      mx += p.x;
      mz += p.z;
      count++;
    }
    if (count > 0) {
      mx /= count;
      mz /= count;
    }

    if (this.mode === 'results') {
      // Continuous orbit around the bowl, nudged towards the champion so the
      // winning car stays prominent as the camera circles.
      const angle = 0.34 + (this.time - this._resultsStartTime) * GAME_FEEL.RESULTS_ORBIT_SPEED;
      const radius = 31.5 * fit;
      const height = 25.5 * fit;
      const tx = winner ? winner.x * 0.35 : 0;
      const tz = winner ? winner.z * 0.35 : 0;
      // Aim below the bowl so the arena + winning car frame in the upper part
      // of the screen, clear of the bottom-anchored results card.
      target.set(tx, -5.4, tz);
      pos.set(tx + Math.sin(angle) * radius, height, tz + Math.cos(angle) * radius);
      return fit;
    }

    // Gameplay / countdown / finishing.
    target.set(mx * 0.09, 1.6, mz * 0.07);
    pos.set(target.x, target.y + 25.6 * fit, target.z + 28.6 * fit);

    const focus = this._focusStrength;
    if (focus > 0.001 && this.focusVehicle) {
      const fp = this.focusVehicle.getPosition();
      const fy = clamp(fp.y, 2.2, 7.0);
      target.set(
        lerp(target.x, fp.x * 0.72, focus),
        lerp(target.y, fy, focus),
        lerp(target.z, fp.z * 0.72, focus),
      );
      const zoom = 1 - 0.3 * focus;
      pos.set(target.x, target.y + 25.6 * fit * zoom, target.z + 28.6 * fit * zoom);
      this._desiredFov = 40 - 3.5 * focus;
    }
    return fit;
  }

  update(dt, aspect, cars, winner = null) {
    this.time += dt;
    this._updateFocus(dt);
    this._computeDesired(aspect, cars, winner);

    this.fovKick = Math.max(0, this.fovKick - 9 * dt);
    const fovTarget = this._desiredFov + this.fovKick;

    if (!this.initialized) {
      this.pos.copy(this._desiredPos);
      this.target.copy(this._desiredTarget);
      this.fov = fovTarget;
      this.initialized = true;
    } else {
      const focused = this.mode === 'game' && this._focusStrength > 0.01;
      const posRate = this.mode === 'game' ? (focused ? 4.4 : 3.1) : this.mode === 'results' ? 2.8 : 2.4;
      const targetRate = this.mode === 'game' ? (focused ? 5.2 : 4.0) : this.mode === 'results' ? 3.0 : 2.8;
      const posK = 1 - Math.exp(-posRate * dt);
      const targetK = 1 - Math.exp(-targetRate * dt);
      this.pos.lerp(this._desiredPos, posK);
      this.target.lerp(this._desiredTarget, targetK);
      const fovRate = this.fovKick > 0.05 || focused ? 12 : 3;
      this.fov += (fovTarget - this.fov) * (1 - Math.exp(-fovRate * dt));
    }

    // Decay camera shake.
    this.trauma = Math.max(0, this.trauma - 1.75 * dt);
    const shake = this.trauma * this.trauma;

    this._forward.subVectors(this.target, this.pos).normalize();
    this._right.crossVectors(this._forward, WORLD_UP).normalize();
    this._up.crossVectors(this._right, this._forward).normalize();

    const t = this.time;
    const sx = (Math.sin(t * 53.3) + Math.sin(t * 31.7 + 1.3) * 0.5) * shake * 0.7;
    const sy = (Math.cos(t * 47.1 + 0.4) + Math.sin(t * 39.3) * 0.5) * shake * 0.55;

    this.camera.position.copy(this.pos);
    if (shake > 0.0005) {
      this.camera.position.addScaledVector(this._right, sx);
      this.camera.position.addScaledVector(this._up, sy);
    }
    this.camera.lookAt(this.target);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
