/**
 * Small zero-asset music sequencer: a looping 16-step synth bassline that
 * gains an arpeggio layer as cars drop, and doubles that arpeggio into a
 * driving 16th-note duel line when only two cars remain. All notes are routed
 * through a dedicated gain onto AudioManager's master bus, so the existing
 * mute control silences music along with SFX and engines.
 */

export const MUSIC_STEPS = 16;
export const MUSIC_STEP_DURATION = 0.125; // 16th notes at 120 BPM

export const MUSIC_STAGE = Object.freeze({
  BASS: 0,
  ARP: 1,
  DUEL: 2,
});

// A minor: A2 . . . A2 C3 . A2 G2 . G2 F2 . G2 . C3
const BASS_PATTERN = [
  45, null, 45, null, 45, 48, null, 45,
  43, null, 43, 41, null, 43, null, 48,
];
// Slow arpeggio (8th notes when three cars remain): A3 E4 C4 A4 E4 G4 C4 E4.
const ARP_SLOW = [57, 64, 60, 69, 64, 67, 60, 64];
// Fast duel arpeggio (16th notes when two cars remain), higher and brighter.
const ARP_FAST = [
  69, 72, 76, 81, 79, 76, 72, 76,
  69, 72, 76, 84, 83, 79, 76, 72,
];

/**
 * Layer for a given number of cars still in the bowl:
 *  - 4 alive (or more): bassline only
 *  - 3 alive: bassline + slow arpeggio
 *  - 2 alive (final duel): bassline + fast arpeggio
 * @param {number} alive
 */
export function musicStageForAlive(alive) {
  const count = Number(alive);
  if (!Number.isFinite(count) || count >= 4) return MUSIC_STAGE.BASS;
  if (count >= 3) return MUSIC_STAGE.ARP;
  return MUSIC_STAGE.DUEL;
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Pure event list for one 16th-note step, exported for headless checks. */
export function musicEventsForStep(step, stage) {
  const s = ((Math.round(step) % MUSIC_STEPS) + MUSIC_STEPS) % MUSIC_STEPS;
  const events = [];
  const bass = BASS_PATTERN[s];
  if (bass !== null) events.push({ voice: 'bass', midi: bass });
  if (stage >= MUSIC_STAGE.ARP) {
    if (stage >= MUSIC_STAGE.DUEL) {
      events.push({ voice: 'arp', midi: ARP_FAST[s], fast: true });
    } else if (s % 2 === 0) {
      events.push({ voice: 'arp', midi: ARP_SLOW[s / 2], fast: false });
    }
  }
  return events;
}

const SCHEDULE_AHEAD = 0.18;
const LOOKAHEAD_START = 0.05;
const MUSIC_GAIN = 0.62;

export class MusicPlayer {
  constructor(ctx, destination = null) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    if (destination && typeof this.out.connect === 'function') this.out.connect(destination);
    this.active = false;
    this.stage = MUSIC_STAGE.BASS;
    this.stepIndex = 0;
    this.nextStepTime = 0;
  }

  setActive(active) {
    const next = active === true;
    if (next === this.active) return;
    this.active = next;
    const now = this.ctx.currentTime;
    if (next) {
      this.stepIndex = 0;
      this.nextStepTime = now + LOOKAHEAD_START;
      this._setGain(MUSIC_GAIN, now, 0.05);
    } else {
      this._setGain(0, now, 0.05);
    }
  }

  setStage(stage) {
    const value = Number(stage);
    if (!Number.isFinite(value)) return;
    this.stage = Math.min(MUSIC_STAGE.DUEL, Math.max(MUSIC_STAGE.BASS, Math.round(value)));
  }

  _setGain(value, now, timeConstant) {
    const gain = this.out.gain;
    if (typeof gain.cancelScheduledValues === 'function') gain.cancelScheduledValues(now);
    if (typeof gain.setTargetAtTime === 'function') gain.setTargetAtTime(value, now, timeConstant);
    else gain.value = value;
  }

  /** Schedule any notes that fall inside the lookahead window. Call each frame. */
  update() {
    if (!this.active) return;
    const now = this.ctx.currentTime;
    // After a suspended tab or a long frame, skip forward instead of bursting
    // every missed note at once.
    if (this.nextStepTime < now - MUSIC_STEP_DURATION) this.nextStepTime = now + LOOKAHEAD_START;
    let scheduled = 0;
    while (this.nextStepTime < now + SCHEDULE_AHEAD && scheduled < 8) {
      this._scheduleStep(this.stepIndex, this.nextStepTime);
      this.stepIndex = (this.stepIndex + 1) % MUSIC_STEPS;
      this.nextStepTime += MUSIC_STEP_DURATION;
      scheduled++;
    }
  }

  _scheduleStep(step, time) {
    for (const event of musicEventsForStep(step, this.stage)) {
      if (event.voice === 'bass') this._scheduleBass(midiToFreq(event.midi), time);
      else this._scheduleArp(midiToFreq(event.midi), time, event.fast);
    }
  }

  _scheduleBass(freq, time) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(freq * 0.5, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.4;
    filter.frequency.setValueAtTime(620, time);
    filter.frequency.exponentialRampToValueAtTime(220, time + 0.15);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.12, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;
    sub.connect(subGain);
    subGain.connect(filter);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.out);
    osc.start(time);
    sub.start(time);
    osc.stop(time + 0.2);
    sub.stop(time + 0.2);
  }

  _scheduleArp(freq, time, fast) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(fast ? 2600 : 1900, time);

    const duration = fast ? 0.09 : 0.14;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(fast ? 0.04 : 0.05, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.out);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  snapshot() {
    return { active: this.active, stage: this.stage, step: this.stepIndex };
  }
}
