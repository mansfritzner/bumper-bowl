/**
 * Shared arena definition.
 *
 * The visible bowl, the Rapier trimesh collider and the vehicle ground query
 * are all generated from this single radial profile, so what you see is
 * exactly what the cars drive on.
 *
 * Profile (radius, height):
 *   0 .. 4.6     flat-ish centre dish
 *   4.6 .. 16.2  smooth concave slope (the main bowl wall)
 *   16.2 .. 17.45 raised lip rising to the crest
 *   17.45 .. 18.8 outer lip rolling down towards the drop
 */

export const ARENA = Object.freeze({
  // Boost pad in the middle of the bowl: crossing into R_BOOST grabs a boost
  // once the pad is armed. Leaving R_BOOST_ARM arms it again, so a car cannot
  // chain boosts while circling inside the ring, while every spawn spot
  // (r >= 3.8) starts armed for a first-lap boost through the middle.
  R_BOOST: 3.1,
  R_BOOST_ARM: 3.62,
  R_BOOST_VISUAL: 3.45,
  R_CENTER: 4.6,
  H_CENTER_EDGE: 0.24,
  R_SHOULDER: 16.2,
  H_SHOULDER: 6.45,
  R_CREST: 17.45,
  H_CREST: 7.0,
  R_EDGE: 18.8,
  H_EDGE: 6.6,
  SEGMENTS: 80,
  GRID_Y: -15,
  FALL_LIMIT: -2.5,
});

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep01(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Height of the driving surface at radius r. */
export function arenaHeight(r) {
  if (r <= 0) return 0;
  if (r < ARENA.R_CENTER) {
    return ARENA.H_CENTER_EDGE * smoothstep01(r / ARENA.R_CENTER);
  }
  if (r < ARENA.R_SHOULDER) {
    const t = (r - ARENA.R_CENTER) / (ARENA.R_SHOULDER - ARENA.R_CENTER);
    return lerp(ARENA.H_CENTER_EDGE, ARENA.H_SHOULDER, smoothstep01(t));
  }
  if (r < ARENA.R_CREST) {
    const t = (r - ARENA.R_SHOULDER) / (ARENA.R_CREST - ARENA.R_SHOULDER);
    return lerp(ARENA.H_SHOULDER, ARENA.H_CREST, smoothstep01(t));
  }
  if (r <= ARENA.R_EDGE) {
    const t = (r - ARENA.R_CREST) / (ARENA.R_EDGE - ARENA.R_CREST);
    return lerp(ARENA.H_CREST, ARENA.H_EDGE, smoothstep01(t));
  }
  return ARENA.H_EDGE;
}

/** Radial derivative dh/dr of the driving surface at radius r. */
export function arenaSlope(r) {
  if (r <= 0) return 0;
  const bump = (t) => 6 * t * (1 - t);
  if (r < ARENA.R_CENTER) {
    const t = r / ARENA.R_CENTER;
    return ((ARENA.H_CENTER_EDGE * bump(t)) / ARENA.R_CENTER);
  }
  if (r < ARENA.R_SHOULDER) {
    const span = ARENA.R_SHOULDER - ARENA.R_CENTER;
    const t = (r - ARENA.R_CENTER) / span;
    return ((ARENA.H_SHOULDER - ARENA.H_CENTER_EDGE) * bump(t)) / span;
  }
  if (r < ARENA.R_CREST) {
    const span = ARENA.R_CREST - ARENA.R_SHOULDER;
    const t = (r - ARENA.R_SHOULDER) / span;
    return ((ARENA.H_CREST - ARENA.H_SHOULDER) * bump(t)) / span;
  }
  if (r < ARENA.R_EDGE) {
    const span = ARENA.R_EDGE - ARENA.R_CREST;
    const t = (r - ARENA.R_CREST) / span;
    return ((ARENA.H_EDGE - ARENA.H_CREST) * bump(t)) / span;
  }
  return 0;
}

/** Sample height + upward surface normal of the bowl at world x/z. */
export function arenaSample(x, z) {
  const r = Math.hypot(x, z);
  if (r > ARENA.R_EDGE) {
    return {
      r,
      inside: false,
      height: ARENA.H_EDGE,
      slope: 0,
      normal: { x: 0, y: 1, z: 0 },
    };
  }
  const height = arenaHeight(r);
  const slope = arenaSlope(r);
  const inv = r > 1e-6 ? 1 / r : 0;
  const nx = -slope * x * inv;
  const nz = -slope * z * inv;
  const len = Math.hypot(nx, 1, nz);
  return {
    r,
    inside: true,
    height,
    slope,
    normal: { x: nx / len, y: 1 / len, z: nz / len },
  };
}

/** Radial sample distances used for the bowl grid (includes profile creases). */
function radialSamples(quality) {
  const sections = [
    [0, ARENA.R_CENTER, 3 + quality],
    [ARENA.R_CENTER, ARENA.R_SHOULDER, 9 + quality * 4],
    [ARENA.R_SHOULDER, ARENA.R_CREST, 2 + quality],
    [ARENA.R_CREST, ARENA.R_EDGE, 2 + quality],
  ];
  const radii = [0];
  for (const [a, b, steps] of sections) {
    for (let i = 1; i <= steps; i++) {
      radii.push(lerp(a, b, i / steps));
    }
  }
  return radii;
}

/**
 * Triangle mesh for the Rapier collider. Returns CCW/upward facing triangles.
 */
export function buildArenaColliderGeometry(segments = 96) {
  const radii = radialSamples(5);
  const vertices = [];
  const indices = [];

  // Centre vertex.
  vertices.push(0, arenaHeight(0), 0);
  const ringStart = [];
  const tau = Math.PI * 2;

  for (let k = 1; k < radii.length; k++) {
    const r = radii[k];
    const h = arenaHeight(r);
    ringStart[k] = vertices.length / 3;
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * tau;
      vertices.push(Math.cos(a) * r, h, Math.sin(a) * r);
    }
  }

  // Centre fan: (centre, next, current) points up.
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    indices.push(0, ringStart[1] + next, ringStart[1] + i);
  }

  // Rings.
  for (let k = 1; k < radii.length - 1; k++) {
    const a = ringStart[k];
    const b = ringStart[k + 1];
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      indices.push(a + i, a + next, b + i);
      indices.push(b + i, a + next, b + next);
    }
  }

  return {
    vertices: new Float32Array(vertices),
    indices: new Uint32Array(indices),
  };
}
