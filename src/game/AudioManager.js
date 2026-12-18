import { BOOST, CAR } from '../config.js';
import { clamp } from '../arena/profile.js';
import { MusicPlayer, musicStageForAlive } from './MusicPlayer.js';

const MASTER_VOLUME = 0.6;

/**
 * Tiny zero-asset audio layer built with the Web Audio API: synthesised
 * countdown beeps, engine hum, impact thumps, ring-out slides, a dynamic
 * looping soundtrack and a victory arpeggio. The context is only created
 * after the first user gesture. Everything routes through the master gain,
 * so the single mute control silences SFX, engines and music together.
 */
export class AudioManager {
  constructor(initialMuted = false) {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.music = null;
    this.engines = [];
    this.muted = initialMuted === true;

    this._unlock = () => {
      if (!this.ctx) this._init();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this._unlock, { passive: true });
      window.addEventListener('keydown', this._unlock);
    }
  }

  get ready() {
    return Boolean(this.ctx && this.master);
  }

  _init() {
    const Ctor = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
      this.music = new MusicPlayer(this.ctx, this.master);

      const length = Math.floor(this.ctx.sampleRate * 1.0);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    } catch {
      this.ctx = null;
      this.master = null;
      this.music = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ready) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER_VOLUME, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  _tone(type, freq, duration, volume, delay = 0, slideTo = null) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  _noise(duration, volume, filterType, frequency, q = 0.8, delay = 0, slideTo = null) {
    if (!this.ready || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(30, frequency), t0);
    filter.Q.value = q;
    if (slideTo !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + duration);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.03);
  }

  // ---- One-shot UI / match sounds -------------------------------------

  click() {
    this._tone('triangle', 620, 0.07, 0.11);
    this._tone('triangle', 930, 0.08, 0.09, 0.045);
  }

  countdown(value) {
    const freq = value === 1 ? 620 : 520;
    this._tone('square', freq, 0.13, 0.1);
    this._tone('triangle', freq, 0.13, 0.08);
  }

  go() {
    this._tone('square', 880, 0.32, 0.11);
    this._tone('triangle', 1320, 0.34, 0.09);
    this._noise(0.3, 0.06, 'highpass', 1800, 0.5);
  }

  /**
   * Impact thump whose timbre follows relative closing speed (0..~1.15):
   * quick plastic taps for light bumps, rounder thuds for medium hits and a
   * layered sub-boom + crunch for heavy ones. Slight random detune keeps
   * repeated hits from sounding identical.
   */
  hit(strength = 0.5) {
    const s = clamp(strength, 0, 1.3);
    const detune = 0.94 + Math.random() * 0.12;
    if (s < 0.22) {
      this._tone('triangle', (260 + s * 120) * detune, 0.07, 0.17, 0, 140);
      this._tone('sine', 150 * detune, 0.09, 0.12, 0, 80);
      this._noise(0.05, 0.1, 'bandpass', (1700 + s * 900) * detune, 1.2);
      return;
    }
    this._tone('sine', (118 + s * 55) * detune, 0.17 + s * 0.09, 0.27 + s * 0.19, 0, 42 + s * 10);
    this._tone('triangle', (95 + s * 30) * detune, 0.11 + s * 0.03, 0.09 + s * 0.08, 0, 50);
    this._noise(0.09 + s * 0.05, 0.13 + s * 0.11, 'bandpass', (900 + s * 650) * detune, 0.9);
    if (s > 0.6) {
      // Heavy hit: sub-bass drop, square crunch and bright debris.
      this._tone('sine', (64 + s * 12) * detune, 0.26 + s * 0.08, 0.17 + s * 0.1, 0, 32);
      this._tone('square', (180 + s * 40) * detune, 0.07, 0.055 + s * 0.03, 0, 70);
      this._noise(0.15 + s * 0.05, 0.09 + s * 0.04, 'highpass', (2100 + s * 500) * detune, 0.5);
    } else if (s > 0.35) {
      this._noise(0.1, 0.05, 'highpass', 1800 * detune, 0.4);
    }
  }

  boost() {
    this._tone('sawtooth', 230, 0.34, 0.11, 0, 820);
    this._tone('square', 460, 0.28, 0.06, 0.03, 1320);
    this._noise(0.42, 0.12, 'bandpass', 650, 1.1, 0, 3400);
  }

  eliminate() {
    this._tone('sawtooth', 560, 0.55, 0.11, 0, 70);
    this._tone('square', 280, 0.42, 0.06, 0.03, 48);
    this._noise(0.6, 0.12, 'bandpass', 1300, 0.8, 0, 180);
  }

  /** Short three-note rise between rounds (the full fanfare is saved for the series). */
  roundWin() {
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      this._tone('square', freq, 0.13, 0.065, i * 0.075);
      this._tone('triangle', freq, 0.16, 0.075, i * 0.075);
    });
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      this._tone('square', freq, 0.19, 0.075, 0.08 + i * 0.1);
      this._tone('triangle', freq, 0.22, 0.085, 0.08 + i * 0.1);
    });
    const chordAt = 0.08 + notes.length * 0.1;
    for (const freq of [523.25, 659.25, 783.99, 1046.5]) {
      this._tone('triangle', freq, 0.55, 0.06, chordAt);
    }
  }

  draw() {
    this._tone('square', 392, 0.25, 0.08);
    this._tone('square', 311.13, 0.4, 0.08, 0.22);
  }

  // ---- Dynamic music ---------------------------------------------------

  /**
   * Drive the looping soundtrack each frame. Active during live play; the
   * alive count selects the layers (bass only -> arp -> fast duel arp).
   * @param {boolean} active
   * @param {number} aliveCount cars still in the bowl
   */
  updateMusic(active, aliveCount) {
    if (!this.ready || !this.music) return;
    this.music.setStage(musicStageForAlive(aliveCount));
    this.music.setActive(active === true);
    this.music.update();
  }

  getMusicState() {
    return this.music ? this.music.snapshot() : null;
  }

  // ---- Continuous engine hums -----------------------------------------

  _ensureEngine(index) {
    while (this.engines.length <= index) {
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.gain.value = 0;
      out.connect(this.master);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.8;
      filter.connect(out);

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 44;
      const gainA = ctx.createGain();
      gainA.gain.value = 0.55;
      oscA.connect(gainA);
      gainA.connect(filter);
      oscA.start();

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 88;
      const gainB = ctx.createGain();
      gainB.gain.value = 0.45;
      oscB.connect(gainB);
      gainB.connect(filter);
      oscB.start();

      // Band-passed noise adds a little tyre scrub when drifting.
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      noiseSrc.loop = true;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 1500;
      noiseFilter.Q.value = 1.4;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0;
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(this.master);
      noiseSrc.start();

      this.engines.push({ out, filter, oscA, oscB, noiseGain });
    }
  }

  /**
   * @param {Array} vehicles
   * @param {boolean} active true while the round is being played
   */
  updateEngines(vehicles, active) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < vehicles.length; i++) {
      this._ensureEngine(i);
      const vehicle = vehicles[i];
      const slot = this.engines[i];
      const on = active && vehicle.active !== false && !vehicle.eliminated;
      const topSpeed = vehicle.boostTimer > 0 ? BOOST.speed : CAR.maxSpeed;
      const ratio = clamp(Math.abs(vehicle.forwardSpeed) / topSpeed, 0, 1.25);
      const base = 44 + ratio * 98;

      slot.oscA.frequency.setTargetAtTime(base, now, 0.05);
      slot.oscB.frequency.setTargetAtTime(base * 2.01, now, 0.05);
      slot.filter.frequency.setTargetAtTime(380 + ratio * 1500, now, 0.06);
      slot.out.gain.setTargetAtTime(on ? 0.04 + ratio * 0.07 : 0, now, 0.08);

      const drift = on ? clamp((Math.abs(vehicle.lateralSpeed) - 3.5) / 13, 0, 1) : 0;
      slot.noiseGain.gain.setTargetAtTime(drift * 0.06, now, 0.08);
    }
  }
}
