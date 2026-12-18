import { ARENA, clamp } from '../arena/profile.js';

const TAU = Math.PI * 2;

function wrapAngle(angle) {
  let a = (angle + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Small deterministic PRNG so AI tests and rounds are reproducible. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * AI tuning. The bot is meant to feel like an eager, slightly clumsy friend:
 * it hunts the centre boost, charges the nearest rival and steers back toward
 * the middle when it gets too close to the rim, but its aim wobbles and it
 * only re-aims a dozen times a second so it can be dodged and bumped out.
 */
export const AI_TUNING = Object.freeze({
  // Steering / aim
  steerGain: 2.4,
  reaction: 0.12,
  attackLead: 0.22,
  aimJitter: 0.11,
  // Safety ring: outside this radius while heading outward, go orbit inward.
  // Once triggered, keep orbiting until back inside safeRing so the bot does
  // not flip-flop between attack and evade on the wall.
  dangerRing: 10.2,
  boostedDangerRing: 5.5,
  hardRing: 13.4,
  boostedHardRing: 9.5,
  safeRing: 8.0,
  orbitRadius: 6.2,
  orbitLead: 0.95,
  // Boost hunting
  chargeWaitMin: 0.15,
  chargeWaitMax: 0.75,
});

/**
 * Simple three-behaviour driver:
 *  1. seek the centre ring / boost when it is available,
 *  2. aim at the nearest living rival and drive at them,
 *  3. steer inward and orbit when near the rim or flying outward.
 *
 * It returns plain controller input `{ throttle, steer }` for the same
 * Vehicle.step() call the keyboard uses.
 */
export class AIDriver {
  constructor(tuning = AI_TUNING, seed = 1) {
    this.tuning = { ...AI_TUNING, ...tuning };
    this.seed = seed;
    this.reset(seed);
  }

  reset(seed = this.seed) {
    this.seed = seed;
    this._rng = mulberry32(seed);
    this.time = 0;
    this.wasBoosting = false;
    this.mode = 'orbit';
    this.desiredYaw = 0;
    this.reactionTimer = 0;
    this.hasTarget = false;
    this.boostUses = 0;
    this.evading = false;
    this.orbitSign = this._rng() < 0.5 ? -1 : 1;
    this.chargeAt = 0.2 + this._rng() * 0.4;
    this.aimBias = (this._rng() * 2 - 1) * this.tuning.aimJitter * 0.5;
  }

  _headingOut(self, ux, uz) {
    return Math.sin(self.yaw) * ux + Math.cos(self.yaw) * uz;
  }

  _nearestRival(self, rivals) {
    let best = null;
    let bestDist = Infinity;
    const p = self.getPosition();
    for (const rival of rivals) {
      if (!rival || rival.eliminated) continue;
      const rp = rival.getPosition();
      const d = Math.hypot(rp.x - p.x, rp.z - p.z);
      if (d < bestDist) {
        bestDist = d;
        best = rival;
      }
    }
    return best;
  }

  _orbitYaw(x, z) {
    const t = this.tuning;
    const theta = Math.atan2(z, x);
    const targetTheta = theta + this.orbitSign * t.orbitLead;
    const tx = Math.cos(targetTheta) * t.orbitRadius;
    const tz = Math.sin(targetTheta) * t.orbitRadius;
    return Math.atan2(tx - x, tz - z);
  }

  _strikeYaw(x, z, rival) {
    const rp = rival.getPosition();
    const rv = rival.getVelocity();
    const dist = Math.hypot(rp.x - x, rp.z - z);
    const lead = clamp(dist / 40, 0, 0.35) * (this.tuning.attackLead / 0.22);
    return Math.atan2(rp.x + rv.x * lead - x, rp.z + rv.z * lead - z);
  }

  /**
   * @param {number} dt fixed timestep
   * @param {import('../physics/Vehicle.js').Vehicle} self
   * @param {Array<import('../physics/Vehicle.js').Vehicle>} rivals living opponents
   * @returns {{throttle: number, steer: number}}
   */
  update(dt, self, rivals = []) {
    const t = this.tuning;
    this.time += dt;
    this.reactionTimer -= dt;

    const pos = self.getPosition();
    const vel = self.getVelocity();
    const x = pos.x;
    const z = pos.z;
    const r = Math.hypot(x, z);
    const invR = r > 1e-4 ? 1 / r : 0;
    const ux = x * invR;
    const uz = z * invR;
    const vOut = vel.x * ux + vel.z * uz;

    const boosting = self.boostTimer > 0;
    if (boosting && !this.wasBoosting) {
      // Fresh boost: enjoy the rush, then hesitate a little before the next run.
      this.boostUses += 1;
      this.chargeAt = this.time + t.chargeWaitMin + this._rng() * (t.chargeWaitMax - t.chargeWaitMin);
    }
    this.wasBoosting = boosting;

    const headingOut = this._headingOut(self, ux, uz);
    const goingOut = vOut > 3 || (headingOut > 0.3 && self.forwardSpeed > 3);
    const hardRing = boosting ? t.boostedHardRing : t.hardRing;
    const dangerRing = boosting ? t.boostedDangerRing : t.dangerRing;
    const inDanger = r > hardRing || (goingOut && r > dangerRing);
    if (inDanger) this.evading = true;
    else if (this.evading && !boosting && r < t.safeRing && vOut < 2.5) this.evading = false;

    const rival = this._nearestRival(self, rivals);
    const canCharge =
      Boolean(rival) &&
      self.boostCooldown <= 0 &&
      self.boostArmed &&
      this.time >= this.chargeAt &&
      r > ARENA.R_BOOST_ARM;

    let mode;
    if (this.evading || !rival) mode = 'orbit';
    else if (boosting) mode = 'strike';
    else if (canCharge) mode = 'charge';
    else mode = 'attack';

    if (mode !== this.mode || !this.hasTarget) {
      this.mode = mode;
      this.hasTarget = true;
      this.reactionTimer = 0;
    }

    // Steering is evaluated continuously against the current target heading,
    // but a new target is only picked every `reaction` seconds (except while
    // orbiting, where the target glides continuously to keep the car planted).
    if (mode === 'orbit') {
      this.desiredYaw = this._orbitYaw(x, z);
      this.reactionTimer = Math.min(this.reactionTimer, t.reaction);
    } else if (this.reactionTimer <= 0) {
      this.reactionTimer = t.reaction;
      if (mode === 'charge') {
        const centreYaw = Math.atan2(-x, -z);
        this.desiredYaw = centreYaw + (this._rng() * 2 - 1) * t.aimJitter * 0.4 + this.aimBias * 0.5;
      } else {
        this.desiredYaw = this._strikeYaw(x, z, rival) + (this._rng() * 2 - 1) * t.aimJitter + this.aimBias;
      }
    }

    const err = wrapAngle(this.desiredYaw - self.yaw);
    const steer = clamp(-err * t.steerGain, -1, 1);
    const absErr = Math.abs(err);

    let throttle;
    if (mode === 'orbit') {
      // Backing off the throttle tightens the turning circle (yaw rate stays
      // full while speed drops) and, unlike braking into reverse, never
      // confuses which way "forward" is.
      if (absErr > 1.25) throttle = 0.25;
      else if (absErr > 0.5) throttle = 0.5;
      else throttle = 0.8;
    } else {
      const align = clamp(1 - (absErr - 0.2) / 1.3, 0, 1);
      throttle = 0.35 + 0.65 * align;
    }

    return { throttle, steer, hold: false };
  }
}
