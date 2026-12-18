import { ARENA, clamp } from '../arena/profile.js';

/**
 * Pure impact-feedback plan shared by Game and the headless checks. Translates
 * the relative closing speed (impact.approach) and contact point into hit SFX
 * strength, camera shake and one or more particle bursts. Rim-side collisions
 * (outer slope / lip) get extra spark bursts at the contact point and on the
 * highlighted crest above it.
 */
export const IMPACT_FX = Object.freeze({
  MIN_APPROACH: 2.5,
  BURST_APPROACH: 6,
  // Contact needs to be on the outer slope to count as a rim hit.
  RIM_RADIUS: 12.8,
  MAX_APPROACH: 37,
  MAX_STRENGTH: 1.15,
});

export function clampToRim(point, radius, lift = 0.15) {
  const angle = Math.atan2(point.z, point.x);
  return {
    x: Math.cos(angle) * radius,
    y: ARENA.H_CREST + lift,
    z: Math.sin(angle) * radius,
  };
}

/**
 * @param {number} approach closing speed along the collision normal (m/s)
 * @param {{x:number,y:number,z:number}} point contact point in world space
 * @returns {{
 *   strength: number,
 *   nearRim: boolean,
 *   shake: number,
 *   bursts: Array<{kind:string, point:{x:number,y:number,z:number}, count:number, power:number, upward:number}>
 * }|null}
 */
export function impactFeedback(approach, point) {
  if (!(approach > IMPACT_FX.MIN_APPROACH)) return null;
  const strength = clamp((approach - 3) / 34, 0, IMPACT_FX.MAX_STRENGTH);
  const reach = Math.hypot(point.x, point.z);
  const nearRim = reach >= IMPACT_FX.RIM_RADIUS;
  const bursts = [];

  if (approach > IMPACT_FX.BURST_APPROACH || nearRim) {
    bursts.push({
      kind: 'hit',
      point: { x: point.x, y: point.y, z: point.z },
      count: 6 + Math.round(strength * 12) + (nearRim ? 4 : 0),
      power: clamp(strength, 0, 1),
      upward: nearRim ? 6 : 4,
    });
  }

  if (nearRim) {
    // Extra sparks at the contact point plus a hazard-coloured splash on the
    // rim lip directly outward from the impact.
    bursts.push({
      kind: 'rimContact',
      point: { x: point.x, y: point.y + 0.15, z: point.z },
      count: 6 + Math.round(strength * 8),
      power: 0.7,
      upward: 7,
    });
    bursts.push({
      kind: 'rimLip',
      point: clampToRim(point, ARENA.R_CREST, 0.15),
      count: 8 + Math.round(strength * 8),
      power: 0.6,
      upward: 7,
    });
  }

  return {
    strength,
    nearRim,
    shake: 0.1 + strength * 0.58 + (nearRim ? 0.08 : 0),
    bursts,
  };
}
