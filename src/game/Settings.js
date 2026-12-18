export const SETTINGS_KEY = 'bumperbowl.settings.v1';

export const DEFAULT_SETTINGS = Object.freeze({
  muted: false,
  mode: 2,
});

export const MIN_MODE = 1;
export const MAX_MODE = 4;

/**
 * Accept only the four known modes; anything corrupt falls back to 2P.
 * @param {unknown} value
 * @returns {number}
 */
export function sanitizeMode(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.mode;
  const rounded = Math.round(n);
  if (rounded < MIN_MODE || rounded > MAX_MODE) return DEFAULT_SETTINGS.mode;
  return rounded;
}

/**
 * @param {unknown} raw parsed JSON from storage
 * @returns {{muted: boolean, mode: number}}
 */
export function sanitizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    muted: source.muted === true,
    mode: sanitizeMode(source.mode),
  };
}

function defaultStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Access to localStorage can throw in privacy modes; fall back to memory.
  }
  return null;
}

/**
 * Tiny localStorage-backed preference store for mute and selected mode.
 * Storage is injected/faked in tests, and any read/write failure is ignored
 * so the game still runs when storage is blocked (private mode, file://).
 */
export class Settings {
  constructor(storage = undefined) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.muted = DEFAULT_SETTINGS.muted;
    this.mode = DEFAULT_SETTINGS.mode;
    this.load();
  }

  load() {
    if (!this.storage) return this;
    try {
      const text = this.storage.getItem(SETTINGS_KEY);
      if (text) {
        const clean = sanitizeSettings(JSON.parse(text));
        this.muted = clean.muted;
        this.mode = clean.mode;
      }
    } catch {
      // Unreadable or malformed storage: keep defaults.
    }
    return this;
  }

  save() {
    if (!this.storage) return false;
    try {
      this.storage.setItem(SETTINGS_KEY, JSON.stringify(this.snapshot()));
      return true;
    } catch {
      return false;
    }
  }

  setMuted(muted) {
    const next = muted === true;
    if (next === this.muted) return false;
    this.muted = next;
    this.save();
    return true;
  }

  setMode(mode) {
    const next = sanitizeMode(mode);
    if (next === this.mode) return false;
    this.mode = next;
    this.save();
    return true;
  }

  snapshot() {
    return { muted: this.muted, mode: this.mode };
  }
}
