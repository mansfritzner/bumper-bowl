import * as THREE from 'three';

const MAX_PARTICLES = 240;
const GRAVITY = -19;

const colorCache = new Map();
function getColor(hex) {
  let c = colorCache.get(hex);
  if (!c) {
    c = new THREE.Color(hex);
    colorCache.set(hex, c);
  }
  return c;
}

/**
 * Tiny pooled particle system used for chunky pixel sparks on impacts and
 * confetti bursts on knock-outs.
 */
export class Effects {
  constructor(scene) {
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.baseColors = new Float32Array(MAX_PARTICLES * 3);
    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.cursor = 0;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -999;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 80);

    const material = new THREE.PointsMaterial({
      size: 0.36,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.geometry = geometry;
  }

  /**
   * @param {{x:number,y:number,z:number}} origin
   * @param {string[]} palette hex colours
   * @param {number} count
   * @param {number} power 0..1
   * @param {number} upward bias added to the vertical launch speed
   */
  emit(origin, palette, count, power = 0.5, upward = 5) {
    const cols = palette.map(getColor);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;

      const theta = Math.random() * Math.PI * 2;
      const outward = 2.5 + Math.random() * (5 + power * 10);
      const radial = 0.3 + Math.random() * 0.7;
      const ix = Math.cos(theta) * radial;
      const iz = Math.sin(theta) * radial;
      // Bias away from the bowl centre a little so ring-outs burst outwards.
      const len = Math.hypot(origin.x, origin.z) || 1;
      const rx = origin.x / len;
      const rz = origin.z / len;

      this.positions[i * 3] = origin.x + ix * 0.35;
      this.positions[i * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.4;
      this.positions[i * 3 + 2] = origin.z + iz * 0.35;

      this.velocities[i * 3] = ix * outward + rx * power * 7;
      this.velocities[i * 3 + 1] = upward * (0.5 + Math.random() * 0.8) + power * 4 * Math.random();
      this.velocities[i * 3 + 2] = iz * outward + rz * power * 7;

      const c = cols[Math.floor(Math.random() * cols.length)];
      this.baseColors[i * 3] = c.r;
      this.baseColors[i * 3 + 1] = c.g;
      this.baseColors[i * 3 + 2] = c.b;
      this.colors[i * 3] = c.r;
      this.colors[i * 3 + 1] = c.g;
      this.colors[i * 3 + 2] = c.b;

      const lifetime = 0.38 + Math.random() * 0.45 + power * 0.2;
      this.life[i] = lifetime;
      this.maxLife[i] = lifetime;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  update(dt) {
    let anyAlive = false;
    const drag = Math.exp(-1.9 * dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) continue;
      anyAlive = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[i * 3 + 1] = -999;
        this.colors[i * 3] = 0;
        this.colors[i * 3 + 1] = 0;
        this.colors[i * 3 + 2] = 0;
        continue;
      }
      this.velocities[i * 3 + 1] += GRAVITY * dt;
      this.velocities[i * 3] *= drag;
      this.velocities[i * 3 + 1] *= drag;
      this.velocities[i * 3 + 2] *= drag;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;

      const fade = Math.min(1, (this.life[i] / this.maxLife[i]) * 2.2);
      this.colors[i * 3] = this.baseColors[i * 3] * fade;
      this.colors[i * 3 + 1] = this.baseColors[i * 3 + 1] * fade;
      this.colors[i * 3 + 2] = this.baseColors[i * 3 + 2] * fade;
    }
    if (anyAlive) {
      this.geometry.attributes.position.needsUpdate = true;
      this.geometry.attributes.color.needsUpdate = true;
    }
  }

  clear() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.life[i] = 0;
      this.positions[i * 3 + 1] = -999;
      this.colors[i * 3] = 0;
      this.colors[i * 3 + 1] = 0;
      this.colors[i * 3 + 2] = 0;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }
}
