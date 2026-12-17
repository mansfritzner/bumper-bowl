import { BOOST, CAR } from '../config.js';
import { ARENA, arenaSample, clamp, lerp, smoothstep01 } from '../arena/profile.js';

const ZERO_INPUT = Object.freeze({ throttle: 0, steer: 0, hold: false });
const HOLD_INPUT = Object.freeze({ throttle: 0, steer: 0, hold: true });

function damp(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

/**
 * Arcade bumper-car controller wrapped around a Rapier rigid body.
 *
 * The physics body is a locked-rotation sphere. Steering, engine force and
 * grip are applied by editing the tangential velocity each fixed step, while
 * gravity, slopes and car-to-car collisions are left entirely to Rapier.
 *
 * The glowing centre ring is a boost pad: once a car has been out past
 * ARENA.R_BOOST_ARM, crossing into ARENA.R_BOOST kicks it forward and lifts
 * its speed cap for a short burst (see BOOST in config.js).
 */
export class Vehicle {
  constructor(handle, playerDef, tuning = CAR) {
    this.id = playerDef.id;
    this.tuning = tuning;
    this.index = playerDef.index;
    this.player = playerDef;
    this.body = handle.body;
    this.chassis = handle.chassis;
    this.bumper = handle.bumper;

    this.active = true;
    this.yaw = 0;
    this.steer = 0;
    this.grounded = true;
    this.eliminated = false;
    this.normal = { x: 0, y: 1, z: 0 };
    this.forward = { x: 0, y: 0, z: 1 };
    this.side = { x: 1, y: 0, z: 0 };
    this.prevVel = { x: 0, y: 0, z: 0 };
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.speed = 0;
    this.forwardAccel = 0;
    this.airTime = 0;
    this.radius = this.tuning.radius;

    this.boostTimer = 0;
    this.boostCooldown = 0;
    this.boostArmed = false;
    this.boostSign = 1;
    this.boostEvent = false;
  }

  /** Put the car on the bowl at x/z, facing `yaw`. */
  reset(x, z, yaw) {
    const sample = arenaSample(x, z);
    const n = sample.normal;
    const y = sample.height + this.tuning.radius / Math.max(n.y, 0.3) + 0.015;

    this.active = true;
    this.yaw = yaw;
    this.steer = 0;
    this.grounded = true;
    this.eliminated = false;
    this.normal.x = n.x;
    this.normal.y = n.y;
    this.normal.z = n.z;
    this.prevVel.x = 0;
    this.prevVel.y = 0;
    this.prevVel.z = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.speed = 0;
    this.forwardAccel = 0;
    this.airTime = 0;
    this.boostTimer = 0;
    this.boostCooldown = 0;
    this.boostArmed = Math.hypot(x, z) >= ARENA.R_BOOST_ARM;
    this.boostSign = 1;
    this.boostEvent = false;
    this._updateBasis();

    this.body.setTranslation({ x, y, z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.chassis.setEnabled(true);
    this.bumper.setEnabled(true);
  }

  eliminate() {
    this.eliminated = true;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.boostTimer = 0;
    this.boostEvent = false;
  }

  /** Take the car out of the roster between matches (colliders off, hidden). */
  park() {
    this.active = false;
    this.eliminated = true;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.speed = 0;
    this.forwardAccel = 0;
    this.boostTimer = 0;
    this.boostCooldown = 0;
    this.boostArmed = false;
    this.boostEvent = false;
    this.body.setTranslation({ x: 0, y: 500, z: 0 }, false);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.chassis.setEnabled(false);
    this.bumper.setEnabled(false);
  }

  get boosting() {
    return this.boostTimer > 0;
  }

  /** Returns true once for the step that grabbed a centre boost. */
  consumeBoost() {
    if (!this.boostEvent) return false;
    this.boostEvent = false;
    return true;
  }

  capturePrevVelocity() {
    const v = this.body.linvel();
    this.prevVel.x = v.x;
    this.prevVel.y = v.y;
    this.prevVel.z = v.z;
  }

  _updateBasis() {
    const n = this.normal;
    // Project the heading vector onto the local ground plane.
    let fx = Math.sin(this.yaw);
    let fy = 0;
    let fz = Math.cos(this.yaw);
    const fn = fx * n.x + fy * n.y + fz * n.z;
    fx -= n.x * fn;
    fy -= n.y * fn;
    fz -= n.z * fn;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl;
    fy /= fl;
    fz /= fl;
    this.forward.x = fx;
    this.forward.y = fy;
    this.forward.z = fz;

    // side = groundNormal x forward (car's local +X axis).
    let sx = n.y * fz - n.z * fy;
    let sy = n.z * fx - n.x * fz;
    let sz = n.x * fy - n.y * fx;
    const sl = Math.hypot(sx, sy, sz) || 1;
    sx /= sl;
    sy /= sl;
    sz /= sl;
    this.side.x = sx;
    this.side.y = sy;
    this.side.z = sz;
  }

  /**
   * Advance the controller by one physics step (called before world.step).
   * @param {number} dt fixed timestep
   * @param {{throttle:number, steer:number, hold?:boolean}|null} input
   */
  step(dt, input = ZERO_INPUT) {
    if (this.eliminated) {
      this.forwardSpeed = 0;
      this.lateralSpeed = 0;
      this.speed = 0;
      return;
    }

    if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);

    const pos = this.body.translation();
    const v = this.body.linvel();
    const sample = arenaSample(pos.x, pos.z);

    let grounded = false;
    if (sample.inside) {
      const supportY = sample.height + this.tuning.radius / Math.max(sample.normal.y, 0.3);
      const gap = pos.y - supportY;
      // Driving uphill gives a large world-space v.y, so "launch" must be
      // measured along the surface normal instead.
      const vn = v.x * sample.normal.x + v.y * sample.normal.y + v.z * sample.normal.z;
      grounded = gap <= this.tuning.groundTolerance && gap >= -0.6 && vn <= this.tuning.airLaunchVy;
    }
    this.grounded = grounded;

    if (!grounded) {
      this.airTime += dt;
      // Gently level the visual body while flying through the air.
      const k = 1 - Math.exp(-this.tuning.airNormalReturn * dt);
      this.normal.x += (0 - this.normal.x) * k;
      this.normal.y += (1 - this.normal.y) * k;
      this.normal.z += (0 - this.normal.z) * k;
      const nl = Math.hypot(this.normal.x, this.normal.y, this.normal.z) || 1;
      this.normal.x /= nl;
      this.normal.y /= nl;
      this.normal.z /= nl;
      this._updateBasis();
      this.forwardAccel = 0;
      this.speed = Math.hypot(v.x, v.y, v.z);
      return;
    }

    this.airTime = 0;
    const n = sample.normal;
    // Analytic normals are already smooth; a tiny blend keeps them calm.
    const nk = 1 - Math.exp(-22 * dt);
    this.normal.x += (n.x - this.normal.x) * nk;
    this.normal.y += (n.y - this.normal.y) * nk;
    this.normal.z += (n.z - this.normal.z) * nk;
    const nlen = Math.hypot(this.normal.x, this.normal.y, this.normal.z) || 1;
    this.normal.x /= nlen;
    this.normal.y /= nlen;
    this.normal.z /= nlen;

    const ctrl = input ?? ZERO_INPUT;
    const hold = Boolean(ctrl.hold);
    const throttle = clamp(ctrl.throttle ?? 0, -1, 1);
    const steerTarget = hold ? 0 : clamp(ctrl.steer ?? 0, -1, 1);

    // Smooth digital key input a little so taps feel deliberate.
    const steerRate = Math.abs(steerTarget) > Math.abs(this.steer) ? this.tuning.steerResponse : this.tuning.steerReturn;
    this.steer = damp(this.steer, steerTarget, steerRate, dt);

    // Initial velocity decomposition along the current heading.
    this._updateBasis();
    const f0 = this.forward;
    const s0 = this.side;
    let vf = v.x * f0.x + v.y * f0.y + v.z * f0.z;
    let vl = v.x * s0.x + v.y * s0.y + v.z * s0.z;
    const speedBefore = Math.hypot(vf, vl);
    const speedNorm = clamp(speedBefore / this.tuning.maxSpeed, 0, 1);

    // Steering rotates the heading; velocity follows through lateral grip.
    if (!hold && Math.abs(this.steer) > 0.001) {
      const turnGrip = clamp(speedBefore / 2.4, 0, 1);
      const boostingTurn = this.boostTimer > 0 ? BOOST.turnMultiplier : 1;
      const turnRate = lerp(this.tuning.turnLow, this.tuning.turnHigh, speedNorm) * boostingTurn;
      this.yaw -= this.steer * turnRate * turnGrip * dt;
      this._updateBasis();
    }

    const f = this.forward;
    const s = this.side;
    vf = v.x * f.x + v.y * f.y + v.z * f.z;
    vl = v.x * s.x + v.y * s.y + v.z * s.z;

    const vfBefore = vf;

    // ---- Centre-ring boost ----------------------------------------------
    const r = Math.hypot(pos.x, pos.z);
    if (r >= ARENA.R_BOOST_ARM) this.boostArmed = true;
    if (!hold && this.boostArmed && this.boostCooldown <= 0 && r <= ARENA.R_BOOST) {
      this.boostArmed = false;
      this.boostTimer = BOOST.duration;
      this.boostCooldown = BOOST.duration + BOOST.recharge;
      this.boostSign = vf < -0.5 ? -1 : 1;
      this.boostEvent = true;
      // Instant kick along the heading (or backwards if reversing through).
      const along = Math.max(0, vf * this.boostSign);
      const boosted = Math.min(BOOST.speed, Math.max(along + BOOST.kick, BOOST.minSpeed));
      vf = boosted * this.boostSign;
    }
    const boosting = !hold && this.boostTimer > 0;

    if (hold) {
      // Winner / countdown hold: sit tight on the surface, no sliding.
      vf = 0;
      vl = 0;
    } else {
      const maxForward = boosting ? BOOST.speed : this.tuning.maxSpeed;
      if (throttle > 0) {
        if (vf < maxForward) {
          const taper = smoothstep01(clamp((maxForward - vf) / this.tuning.accelTaper, 0, 1));
          const accel = boosting ? Math.max(this.tuning.accel, BOOST.accel) : this.tuning.accel;
          vf += accel * throttle * (0.06 + 0.94 * taper) * dt;
        }
      } else if (throttle < 0) {
        if (vf > -this.tuning.reverseSpeed) {
          const taper = smoothstep01(clamp((vf + this.tuning.reverseSpeed) / this.tuning.reverseTaper, 0, 1));
          vf += throttle * this.tuning.reverseAccel * (0.06 + 0.94 * taper) * dt;
        }
      } else {
        // Coasting: gentle drag plus a constant rolling deceleration.
        const drag = Math.exp(-this.tuning.coastDrag * dt);
        vf *= drag;
        const decel = this.tuning.coastDecel * dt;
        if (vf > 0) vf = Math.max(0, vf - decel);
        else if (vf < 0) vf = Math.min(0, vf + decel);
      }

      if (boosting) {
        // Rocket thrust along the boost direction, even when off the throttle.
        const target = BOOST.speed * this.boostSign;
        const delta = target - vf;
        if (Math.abs(delta) > 0.001 && delta * this.boostSign > 0) {
          const a = Math.min(BOOST.accel, Math.abs(delta) * 5);
          vf += this.boostSign * a * dt;
        }
      }

      // Small general drag while on the throttle keeps top speed stable.
      const rolling = Math.exp(-this.tuning.driveDrag * dt);
      vf *= rolling;
      vl *= rolling;

      // Lateral grip: strong when slow, loose when fast / steering (drift).
      // Small sideways speeds also get extra stability so mesh facets and
      // tiny bumps never make a straight line wobble, while real knockbacks
      // (large lateral speed) keep their momentum.
      const smoothSpeed = smoothstep01(speedNorm);
      let grip = lerp(this.tuning.gripLow, this.tuning.gripHigh, smoothSpeed);
      grip *= 1 - this.tuning.gripSteerCut * Math.abs(this.steer);
      const smallSlip = 1 - smoothstep01(clamp((Math.abs(vl) - 1.0) / 5.0, 0, 1));
      grip += this.tuning.stabilityGrip * smallSlip * (1 - 0.85 * Math.abs(this.steer));
      if (boosting) grip *= BOOST.gripMultiplier;
      vl *= Math.exp(-grip * dt);
    }

    // Rebuild the tangential velocity. The normal component is removed so
    // the car stays planted; upward impulses from impacts launch it instead.
    let vx = f.x * vf + s.x * vl;
    let vy = f.y * vf + s.y * vl;
    let vz = f.z * vf + s.z * vl;
    const total = Math.hypot(vx, vy, vz);
    if (total > this.tuning.maxTotalSpeed) {
      const scale = this.tuning.maxTotalSpeed / total;
      vx *= scale;
      vy *= scale;
      vz *= scale;
    }

    this.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    this.forwardSpeed = vf;
    this.lateralSpeed = vl;
    this.speed = Math.hypot(vx, vy, vz);
    this.forwardAccel = (vf - vfBefore) / dt;
  }

  getPosition() {
    const p = this.body.translation();
    return { x: p.x, y: p.y, z: p.z };
  }

  getVelocity() {
    const v = this.body.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }
}

export { ZERO_INPUT, HOLD_INPUT };
