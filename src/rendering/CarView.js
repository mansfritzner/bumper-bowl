import * as THREE from 'three';
import { CAR, PALETTE } from '../config.js';
import { clamp } from '../arena/profile.js';

// Geometry is shared between cars; only the paints differ.
const GEO = {
  tire: (() => {
    const g = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 8);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  hub: (() => {
    const g = new THREE.CylinderGeometry(0.17, 0.17, 0.315, 6);
    g.rotateZ(Math.PI / 2);
    return g;
  })(),
  bumper: (() => {
    const g = new THREE.TorusGeometry(0.84, 0.145, 5, 14);
    g.rotateX(Math.PI / 2);
    return g;
  })(),
  box: new THREE.BoxGeometry(1, 1, 1),
  torso: new THREE.CylinderGeometry(0.24, 0.33, 0.4, 6),
  helmet: new THREE.IcosahedronGeometry(0.35, 0),
  antennaBall: new THREE.OctahedronGeometry(0.16, 0),
};

const matte = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.05, flatShading: true, ...extra });

const SHARED_MATS = {
  ink: matte(PALETTE.ink, { roughness: 0.7 }),
  tire: matte('#1c0f3a', { roughness: 0.9 }),
  bumper: matte('#221242', { roughness: 0.78 }),
  chrome: matte(PALETTE.cream, { roughness: 0.35, metalness: 0.25 }),
  lamp: new THREE.MeshStandardMaterial({
    color: '#ffe56b',
    emissive: '#ffb300',
    emissiveIntensity: 0.85,
    roughness: 0.35,
    flatShading: true,
  }),
  tail: new THREE.MeshStandardMaterial({
    color: '#ff405c',
    emissive: '#d61b48',
    emissiveIntensity: 0.7,
    roughness: 0.4,
    flatShading: true,
  }),
};

function makeVehicleMats(player) {
  return {
    primary: matte(player.color, { roughness: 0.42, metalness: 0.12 }),
    light: matte(player.lightColor, { roughness: 0.45, metalness: 0.1 }),
    dark: matte(player.darkColor, { roughness: 0.55 }),
    glow: new THREE.MeshStandardMaterial({
      color: player.lightColor,
      emissive: player.color,
      emissiveIntensity: 0.9,
      roughness: 0.3,
      flatShading: true,
    }),
  };
}

function addMesh(parent, geometry, material, position, scale = null, rotation = null) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  if (scale) mesh.scale.set(...scale);
  if (rotation) mesh.rotation.set(...rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addBox(parent, material, size, position, rotation = null) {
  return addMesh(parent, GEO.box, material, position, size, rotation);
}

/**
 * Low-poly chunky bumper car: big helmeted driver, fat tires, springy dark
 * bumper ring, spoiler and an antenna topper in the player's colour.
 */
export function createCarView(player) {
  const root = new THREE.Group();
  root.name = `Car-${player.id}`;

  const lean = new THREE.Group();
  root.add(lean);

  const mats = makeVehicleMats(player);

  // Bumper ring (XZ plane, slightly stretched front-to-back).
  addMesh(lean, GEO.bumper, SHARED_MATS.bumper, [0, -0.4, 0], [1.0, 1.0, 1.13]);

  // Main tub, hood, nose and side pods.
  addBox(lean, mats.primary, [1.56, 0.44, 1.84], [0, -0.12, 0]);
  addBox(lean, mats.dark, [0.16, 0.2, 1.02], [0.78, -0.2, 0.02]);
  addBox(lean, mats.dark, [0.16, 0.2, 1.02], [-0.78, -0.2, 0.02]);
  addBox(lean, mats.light, [1.2, 0.18, 1.0], [0, 0.19, 0.34]);
  addBox(lean, mats.primary, [1.36, 0.3, 0.3], [0, -0.04, 0.86]);

  // Headlights + rear lights.
  addBox(lean, SHARED_MATS.lamp, [0.28, 0.17, 0.08], [0.42, 0.02, 1.01]);
  addBox(lean, SHARED_MATS.lamp, [0.28, 0.17, 0.08], [-0.42, 0.02, 1.01]);
  addBox(lean, SHARED_MATS.tail, [0.22, 0.13, 0.07], [0.44, 0.08, -0.94]);
  addBox(lean, SHARED_MATS.tail, [0.22, 0.13, 0.07], [-0.44, 0.08, -0.94]);

  // Rear block + spoiler.
  addBox(lean, SHARED_MATS.ink, [1.06, 0.3, 0.34], [0, 0.1, -0.76]);
  addBox(lean, SHARED_MATS.ink, [0.12, 0.36, 0.12], [0.52, 0.32, -0.86]);
  addBox(lean, SHARED_MATS.ink, [0.12, 0.36, 0.12], [-0.52, 0.32, -0.86]);
  addBox(lean, mats.light, [1.6, 0.12, 0.34], [0, 0.58, -0.9]);

  // Cockpit + driver.
  addBox(lean, SHARED_MATS.ink, [0.84, 0.24, 0.64], [0, 0.37, -0.16]);
  addBox(lean, mats.dark, [0.86, 0.54, 0.16], [0, 0.62, -0.48]);
  addMesh(lean, GEO.torso, mats.primary, [0, 0.55, -0.16]);
  addMesh(lean, GEO.helmet, mats.light, [0, 0.95, -0.12], [1.0, 0.95, 1.0]).castShadow = true;
  addBox(lean, SHARED_MATS.ink, [0.5, 0.15, 0.15], [0, 0.97, 0.14]);

  // Antenna with a glowing topper.
  addBox(lean, SHARED_MATS.ink, [0.055, 0.6, 0.055], [-0.58, 0.84, -0.78]);
  const antenna = addMesh(lean, GEO.antennaBall, mats.glow, [-0.58, 1.17, -0.78]);

  // Wheels: pivot (steering) -> spin (rolling) -> tire + hub.
  const wheels = [];
  const wheelDefs = [
    { x: 0.83, z: 0.67, front: true },
    { x: -0.83, z: 0.67, front: true },
    { x: 0.83, z: -0.67, front: false },
    { x: -0.83, z: -0.67, front: false },
  ];
  for (const def of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(def.x, -0.67, def.z);
    lean.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);
    addMesh(spin, GEO.tire, SHARED_MATS.tire, [0, 0, 0]);
    addMesh(spin, GEO.hub, mats.light, [0, 0, 0]);
    wheels.push({ pivot, spin, front: def.front });
  }

  const state = {
    root,
    lean,
    wheels,
    glowMat: mats.glow,
    antenna,
    tumble: new THREE.Euler(0, 0, 0),
    roll: 0,
    pitch: 0,
    wheelAngle: 0,
    steerVisual: 0,
    time: 0,
    boostGlow: 0,
  };
  resetCarView(state);
  return state;
}

export function resetCarView(view) {
  view.root.visible = true;
  view.tumble.set(0, 0, 0);
  view.roll = 0;
  view.pitch = 0;
  view.wheelAngle = 0;
  view.steerVisual = 0;
  view.time = 0;
  view.boostGlow = 0;
  view.glowMat.emissiveIntensity = 0.9;
  view.antenna.scale.setScalar(1);
  view.lean.rotation.set(0, 0, 0);
  for (const w of view.wheels) {
    w.spin.rotation.x = 0;
    w.pivot.rotation.y = 0;
  }
}

const _n = new THREE.Vector3();
const _f = new THREE.Vector3();
const _x = new THREE.Vector3();
const _z = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _tumble = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Sync the visual car with the physics state. */
export function updateCarView(view, vehicle, dt) {
  const pos = vehicle.getPosition();

  if (vehicle.active === false || (vehicle.eliminated && pos.y < -26)) {
    view.root.visible = false;
    return;
  }
  view.root.visible = true;
  view.root.position.set(pos.x, pos.y, pos.z);

  // Antenna topper flares and throbs while a centre-ring boost is burning.
  view.time += dt;
  const boostTarget = vehicle.boostTimer > 0 ? clamp(vehicle.boostTimer / 0.22, 0, 1) : 0;
  view.boostGlow += (boostTarget - view.boostGlow) * (1 - Math.exp(-12 * dt));
  const flicker = 0.5 + 0.5 * Math.sin(view.time * 24);
  view.glowMat.emissiveIntensity = 0.9 + view.boostGlow * (1.5 + flicker * 0.9);
  view.antenna.scale.setScalar(1 + view.boostGlow * (0.35 + flicker * 0.15));

  _n.set(vehicle.normal.x, vehicle.normal.y, vehicle.normal.z).normalize();
  _f.set(Math.sin(vehicle.yaw), 0, Math.cos(vehicle.yaw));
  _f.addScaledVector(_n, -_f.dot(_n));
  if (_f.lengthSq() < 1e-4) _f.set(Math.sin(vehicle.yaw), 0, Math.cos(vehicle.yaw));
  _f.normalize();
  _x.crossVectors(_n, _f).normalize();
  _z.crossVectors(_x, _n).normalize();
  _mat.makeBasis(_x, _n, _z);
  _q.setFromRotationMatrix(_mat);

  if (vehicle.eliminated) {
    // Exaggerated tumbling fall once a car is knocked out of the bowl.
    view.tumble.x += dt * 4.4;
    view.tumble.y += dt * 2.6;
    view.tumble.z += dt * 3.3;
    _tumble.setFromEuler(view.tumble);
    _q.multiply(_tumble);
  }
  view.root.quaternion.copy(_q);

  const speedRatio = clamp(vehicle.forwardSpeed / CAR.maxSpeed, -1, 1);
  const k = 1 - Math.exp(-10 * dt);
  const rollTarget = -vehicle.steer * Math.min(Math.abs(speedRatio), 1) * 0.105;
  const pitchTarget = clamp(-vehicle.forwardAccel * 0.0032, -0.075, 0.075);
  view.roll += (rollTarget - view.roll) * k;
  view.pitch += (pitchTarget - view.pitch) * k;
  view.lean.rotation.z = view.roll;
  view.lean.rotation.x = view.pitch;

  view.steerVisual += (-vehicle.steer * 0.52 - view.steerVisual) * (1 - Math.exp(-14 * dt));
  for (const w of view.wheels) {
    if (w.front) w.pivot.rotation.y = view.steerVisual;
    if (!vehicle.eliminated) {
      view.wheelAngle += (vehicle.forwardSpeed / 0.38) * dt;
    } else {
      view.wheelAngle += 9 * dt;
    }
    w.spin.rotation.x = view.wheelAngle;
  }
}
