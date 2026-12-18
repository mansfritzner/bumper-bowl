import { clamp, lerp, smoothstep01 } from '../arena/profile.js';
import { GAME_FEEL } from '../config.js';

/**
 * Pure presentation clock for the round-winning knockout: a short hit-stop
 * (simulation time scale 0) followed by a slow-motion beat that eases back to
 * normal speed. Game.update() feeds the returned scale into its fixed-step
 * accumulator so physics, AI and round timers all slow together while the
 * camera, particles and UI keep animating in real time.
 */
export class TimeFeel {
  constructor(tuning = GAME_FEEL) {
    this.hitstopDuration = tuning.KNOCKOUT_HITSTOP;
    this.slowmoDuration = tuning.KNOCKOUT_SLOWMO;
    this.slowmoScale = tuning.KNOCKOUT_SLOWMO_SCALE;
    this.reset();
  }

  reset() {
    this.hitstopRemaining = 0;
    this.slowmoRemaining = 0;
    this.slowmoTotal = this.slowmoDuration;
    this.scale = 1;
  }

  /** Start the hit-stop + slow-mo beat for a winning knockout. */
  triggerKnockout() {
    this.hitstopRemaining = this.hitstopDuration;
    this.slowmoRemaining = this.slowmoDuration;
    this.slowmoTotal = this.slowmoDuration;
    this.scale = this.hitstopDuration > 0 ? 0 : this.slowmoScale;
  }

  /** Advance real time by `dt` and return the simulation time scale. */
  update(dt) {
    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      this.scale = 0;
      return 0;
    }
    if (this.slowmoRemaining > 0) {
      this.slowmoRemaining = Math.max(0, this.slowmoRemaining - dt);
      const t = this.slowmoTotal > 0 ? this.slowmoRemaining / this.slowmoTotal : 0;
      // Hold the slow beat, then ease smoothly back to normal speed.
      const hold = smoothstep01(clamp(t / 0.38, 0, 1));
      this.scale = lerp(1, this.slowmoScale, hold);
      return this.scale;
    }
    this.scale = 1;
    return 1;
  }

  get frozen() {
    return this.scale <= 0;
  }
}
