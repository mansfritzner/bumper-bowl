import * as THREE from 'three';
import { ARENA, arenaHeight, lerp } from '../arena/profile.js';

/** Tile bands from the centre outwards. Radii are shared with the profile. */
const CENTER_BANDS = [
  { r0: 0, r1: 1.25, color: '#1547d2' },
  { r0: 1.25, r1: 2.35, color: '#1e70ff' },
  { r0: 2.35, r1: 3.3, color: '#21c0ff' },
  { r0: 3.3, r1: 4.5, color: '#1a59df' },
  { r0: 4.5, r1: 5.0, color: '#ffd23f' },
  { r0: 5.0, r1: 5.4, color: '#ff8a1f' },
];

const CHECKER_COLORS = ['#5d2ce2', '#7d46ff'];
const CHECKER_BANDS = 12;

const RIM_BANDS = [
  { r0: ARENA.R_SHOULDER, r1: ARENA.R_CREST, colors: ['#ffd23f', '#ff8a1f'], group: 3, steps: 3 },
  { r0: ARENA.R_CREST, r1: ARENA.R_EDGE, colors: ['#ff7a22', '#e7481a'], group: 2, steps: 3 },
];

function wavePoint(r, theta) {
  return [Math.cos(theta) * r, arenaHeight(r), Math.sin(theta) * r];
}

/** Non-indexed, vertex-coloured driving surface that exactly follows the profile. */
function buildSurfaceGeometry() {
  const segments = ARENA.SEGMENTS;
  const tau = Math.PI * 2;
  const positions = [];
  const colors = [];
  const cache = new Map();
  const col = (hex) => {
    if (!cache.has(hex)) cache.set(hex, new THREE.Color(hex));
    return cache.get(hex);
  };

  const addTriangle = (a, b, c, color) => {
    positions.push(...a, ...b, ...c);
    // pushColor expects a Color; duplicate the RGB values three times.
    for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
  };

  const addBand = (r0, r1, steps, colorAt) => {
    for (let s = 0; s < steps; s++) {
      const ra = lerp(r0, r1, s / steps);
      const rb = lerp(r0, r1, (s + 1) / steps);
      const ha = arenaHeight(ra);
      const hb = arenaHeight(rb);
      for (let i = 0; i < segments; i++) {
        const t0 = (i / segments) * tau;
        const t1 = ((i + 1) / segments) * tau;
        const color = colorAt(i, ra, rb);
        if (ra === 0) {
          const p0 = [0, ha, 0];
          const p1 = [Math.cos(t0) * rb, hb, Math.sin(t0) * rb];
          const p2 = [Math.cos(t1) * rb, hb, Math.sin(t1) * rb];
          // (centre, next, current) faces up.
          addTriangle(p0, p2, p1, color);
        } else {
          const a0 = [Math.cos(t0) * ra, ha, Math.sin(t0) * ra];
          const a1 = [Math.cos(t1) * ra, ha, Math.sin(t1) * ra];
          const b0 = [Math.cos(t0) * rb, hb, Math.sin(t0) * rb];
          const b1 = [Math.cos(t1) * rb, hb, Math.sin(t1) * rb];
          addTriangle(a0, a1, b0, color);
          addTriangle(b0, a1, b1, color);
        }
      }
    }
  };

  // Central target rings.
  for (const band of CENTER_BANDS) {
    addBand(band.r0, band.r1, 2, () => col(band.color));
  }

  // Purple checker slope.
  const checkerStart = 5.4;
  const checkerEnd = ARENA.R_SHOULDER;
  const bandWidth = (checkerEnd - checkerStart) / CHECKER_BANDS;
  for (let b = 0; b < CHECKER_BANDS; b++) {
    const r0 = checkerStart + b * bandWidth;
    const r1 = r0 + bandWidth;
    addBand(r0, r1, 2, (i) => {
      const group = Math.floor(i / 2);
      return col(CHECKER_COLORS[(group + b) % 2]);
    });
  }

  // Hazard-striped raised lip and outer roll-off.
  for (const band of RIM_BANDS) {
    addBand(band.r0, band.r1, band.steps, (i) => {
      const group = Math.floor(i / band.group);
      return col(band.colors[group % band.colors.length]);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Outer hull rings: [radius, y, palette, mode]. Palette alternates by sector group. */
const SHELL_PROFILE = [
  { r: ARENA.R_EDGE, y: ARENA.H_EDGE, colors: ['#27d7ff', '#1db8ff'], mode: 'trim' },
  { r: 19.28, y: 6.44, colors: ['#1e8cff', '#27b4ff'], mode: 'alt' },
  { r: 19.5, y: 6.02, colors: ['#1659dc', '#1b72f2'], mode: 'alt' },
  { r: 19.5, y: 5.56, colors: ['#1a0b4d'], mode: 'solid' },
  { r: 19.22, y: 5.3, colors: ['#2c1178', '#3b1a9e'], mode: 'alt' },
  { r: 18.5, y: 4.45, colors: ['#ff8a1f'], mode: 'solid' },
  { r: 17.5, y: 3.5, colors: ['#ffb52e', '#ff8a1f'], mode: 'alt' },
  { r: 15.6, y: 2.1, colors: ['#34178c', '#28106f'], mode: 'alt' },
  { r: 12.0, y: 0.3, colors: ['#2d127f', '#3b1b9c'], mode: 'alt' },
  { r: 7.2, y: -1.2, colors: ['#1f0c5c', '#291174'], mode: 'alt' },
  { r: 2.5, y: -2.0, colors: ['#17083f'], mode: 'solid' },
  { r: 0, y: -2.25, colors: ['#120633'], mode: 'solid' },
];

function buildShellGeometry() {
  const segments = 40;
  const tau = Math.PI * 2;
  const positions = [];
  const colors = [];
  const cache = new Map();
  const col = (hex) => {
    if (!cache.has(hex)) cache.set(hex, new THREE.Color(hex));
    return cache.get(hex);
  };

  for (let k = 0; k < SHELL_PROFILE.length - 1; k++) {
    const ringA = SHELL_PROFILE[k];
    const ringB = SHELL_PROFILE[k + 1];
    for (let i = 0; i < segments; i++) {
      const t0 = (i / segments) * tau;
      const t1 = ((i + 1) / segments) * tau;
      const a0 = [Math.cos(t0) * ringA.r, ringA.y, Math.sin(t0) * ringA.r];
      const a1 = [Math.cos(t1) * ringA.r, ringA.y, Math.sin(t1) * ringA.r];
      const b0 = [Math.cos(t0) * ringB.r, ringB.y, Math.sin(t0) * ringB.r];
      const b1 = [Math.cos(t1) * ringB.r, ringB.y, Math.sin(t1) * ringB.r];

      let color;
      if (ringB.mode === 'solid' || ringA.mode === 'trim') {
        color = col(ringA.mode === 'trim' ? ringA.colors[0] : ringB.colors[0]);
      } else {
        const group = Math.floor(i / 2) + k;
        const pal = ringB.colors;
        color = col(pal[group % pal.length]);
      }

      // Outward/downward facing order (material is double sided anyway).
      positions.push(...a0, ...b0, ...a1);
      positions.push(...b0, ...b1, ...a1);
      for (let v = 0; v < 6; v++) colors.push(color.r, color.g, color.b);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Thin band that hugs the bowl surface between two radii (for the boost pad). */
function buildPadBand(r0, r1, lift = 0.05, segments = 64) {
  const positions = [];
  const indices = [];
  const tau = Math.PI * 2;
  const h0 = arenaHeight(r0) + lift;
  const h1 = arenaHeight(r1) + lift;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * tau;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * r0, h0, s * r0, c * r1, h1, s * r1);
  }
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    const a0 = i * 2;
    const b0 = i * 2 + 1;
    const a1 = next * 2;
    const b1 = next * 2 + 1;
    indices.push(a0, b0, a1, b0, b1, a1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Soft disc with radial UVs, used for the boost pad glow. */
function buildPadGlow(radius, lift = 0.045, segments = 48) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const tau = Math.PI * 2;
  const hEdge = arenaHeight(radius) + lift;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * tau;
    const next = ((i + 1) / segments) * tau;
    positions.push(0, lift, 0);
    positions.push(Math.cos(a) * radius, hEdge, Math.sin(a) * radius);
    positions.push(Math.cos(next) * radius, hEdge, Math.sin(next) * radius);
    uvs.push(0, 0.5, 1, 0.5, 1, 0.5);
    indices.push(i * 3, i * 3 + 1, i * 3 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function createPadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 4;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0, 'rgba(140, 240, 255, 0.95)');
  gradient.addColorStop(0.45, 'rgba(80, 200, 255, 0.5)');
  gradient.addColorStop(1, 'rgba(40, 140, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Glowing target pad on the centre dish. The outer ring sits on the boost
 * trigger radius, the inner rings and glow pulse gently, and pulse() sends a
 * bright ripple outwards when a car scores a boost.
 */
function createBoostPad() {
  const group = new THREE.Group();
  group.name = 'BoostPad';

  const makeRingMat = (color, opacity) =>
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

  const outerMat = makeRingMat('#7fe9ff', 0.5);
  const midMat = makeRingMat('#8ff1ff', 0.4);
  const innerMat = makeRingMat('#ffd23f', 0.45);
  const glowMat = new THREE.MeshBasicMaterial({
    map: createPadTexture(),
    color: '#9feaff',
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const glow = new THREE.Mesh(buildPadGlow(ARENA.R_BOOST_VISUAL), glowMat);
  const outer = new THREE.Mesh(buildPadBand(2.94, 3.24), outerMat);
  const mid = new THREE.Mesh(buildPadBand(1.76, 2.0), midMat);
  const inner = new THREE.Mesh(buildPadBand(0.55, 0.78), innerMat);
  for (const mesh of [glow, outer, mid, inner]) {
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  const cyan = new THREE.Color('#7fe9ff');
  const hot = new THREE.Color('#ffe36b');
  const midCyan = new THREE.Color('#8ff1ff');
  const midHot = new THREE.Color('#fff4c2');
  const state = { time: 0, pulse: 0 };

  const api = {
    group,
    pulse(amount = 1) {
      state.pulse = Math.min(1.4, Math.max(state.pulse, amount));
    },
    update(dt) {
      state.time += dt;
      state.pulse = Math.max(0, state.pulse - dt * 2.1);
      const wave = 0.5 + 0.5 * Math.sin(state.time * 3.2);
      const wave2 = 0.5 + 0.5 * Math.sin(state.time * 3.2 + 1.4);
      const p = state.pulse;
      outerMat.opacity = 0.36 + 0.24 * wave + p * 0.55;
      outerMat.color.lerpColors(cyan, hot, state.pulse);
      midMat.opacity = 0.26 + 0.2 * wave2 + p * 0.4;
      midMat.color.lerpColors(midCyan, midHot, state.pulse);
      innerMat.opacity = 0.32 + 0.18 * wave + p * 0.35;
      glowMat.opacity = 0.17 + 0.05 * wave + p * 0.32;
    },
  };
  return api;
}

/** Build the complete bowl (driving surface + colourful outer hull + boost pad). */
export function createArena() {
  const group = new THREE.Group();
  group.name = 'BumperBowlArena';

  const surfaceMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    metalness: 0.06,
    flatShading: true,
  });
  const surface = new THREE.Mesh(buildSurfaceGeometry(), surfaceMat);
  surface.receiveShadow = true;
  surface.name = 'BowlDrivingSurface';
  group.add(surface);

  const shellMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.12,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const shell = new THREE.Mesh(buildShellGeometry(), shellMat);
  shell.castShadow = true;
  shell.receiveShadow = true;
  shell.name = 'BowlOuterHull';
  group.add(shell);

  const pad = createBoostPad();
  group.add(pad.group);
  group.userData.update = pad.update;
  group.userData.pulse = pad.pulse;

  return group;
}
