const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

const MAX_PLAYERS = 4;
const STICK_DEADZONE = 0.22;
const BUTTON_PRESSED = 0.5;

// Standard Gamepad mapping button indices.
const PAD_BUTTON = Object.freeze({
  A: 0,
  B: 1,
  LT: 6,
  RT: 7,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
});

// Button presses exposed as one-frame virtual key codes (same as Enter).
const PAD_CONFIRM_EDGES = Object.freeze([
  [PAD_BUTTON.A, 'GamepadA'],
  [PAD_BUTTON.START, 'GamepadStart'],
]);

const NO_PAD_INPUT = Object.freeze({ throttle: 0, steer: 0 });

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function applyDeadzone(value, deadzone = STICK_DEADZONE) {
  if (!Number.isFinite(value)) return 0;
  const abs = Math.abs(value);
  if (abs <= deadzone) return 0;
  return Math.sign(value) * Math.min(1, (abs - deadzone) / (1 - deadzone));
}

function toCodes(binding) {
  if (Array.isArray(binding)) return binding.filter((code) => typeof code === 'string');
  return typeof binding === 'string' ? [binding] : [];
}

function defaultGetGamepads() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      return navigator.getGamepads();
    }
  } catch {
    // Some browsers throw when gamepad access is blocked by permissions.
  }
  return null;
}

function isInteractiveTarget(target) {
  return Boolean(
    target &&
      typeof target.closest === 'function' &&
      target.closest('button, a, input, select, textarea, [contenteditable="true"]'),
  );
}

/**
 * Keyboard + Gamepad input with simultaneous key support.
 *
 * Keyboard bindings are stored per player slot; each direction may map to one
 * code or an array of alternate codes (P4 has numpad, row digits and TFGH).
 * Standard-mapping gamepads are polled once per frame, auto-assigned to player
 * slots in connection order (first pad -> P1, second -> P2, ...), and merged
 * with that slot's keyboard input. Stick/D-pad steer, A/RT drive, B/LT brake.
 */
export class InputManager {
  constructor(options = {}) {
    this.down = new Set();
    this.pressed = new Set();
    this.bindingsByPlayer = new Map();

    // padIndex -> player slot (0..3)
    this.padAssignments = new Map();
    // padIndex -> latest snapshot { id, values, pressed, axes }
    this.padStates = new Map();
    // controller id -> last slot, so reconnecting a pad restores its seat
    this.padSlotById = new Map();

    const getpads = Object.prototype.hasOwnProperty.call(options, 'getGamepads')
      ? options.getGamepads
      : defaultGetGamepads;
    this._getGamepads = () => (typeof getpads === 'function' ? getpads() : null);

    this._onKeyDown = (event) => {
      const interactive = isInteractiveTarget(event.target);
      // Arrow keys should never scroll the page during play.
      if (SCROLL_KEYS.has(event.code) && !interactive) event.preventDefault();
      // Let focused buttons/links handle Enter and Space natively.
      if (interactive && (event.code === 'Enter' || event.code === 'Space')) return;
      if (!event.repeat) this.pressed.add(event.code);
      this.down.add(event.code);
    };

    this._onKeyUp = (event) => {
      this.down.delete(event.code);
    };

    this._onBlur = () => this.clear();
    this._onVisibility = () => {
      if (document.hidden) this.clear();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._onKeyDown);
      window.addEventListener('keyup', this._onKeyUp);
      window.addEventListener('blur', this._onBlur);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._onVisibility);
    }
  }

  addPlayer(index, controls) {
    this.bindingsByPlayer.set(index, {
      up: toCodes(controls.up),
      down: toCodes(controls.down),
      left: toCodes(controls.left),
      right: toCodes(controls.right),
    });
  }

  // ---- Gamepad polling --------------------------------------------------

  /**
   * Read all connected gamepads, update slot assignments and virtual button
   * edges. Call once per animation frame before reading input.
   * @returns {boolean} true when pad-to-player assignments changed (for UI)
   */
  pollGamepads() {
    let list = null;
    try {
      list = this._getGamepads();
    } catch {
      list = null;
    }

    const seen = new Map();
    if (list && typeof list.length === 'number') {
      for (let i = 0; i < list.length; i++) {
        const pad = list[i];
        if (!pad || !pad.connected) continue;
        const index = Number.isInteger(pad.index) ? pad.index : i;
        if (!seen.has(index)) seen.set(index, pad);
      }
    }

    let changed = false;

    // Drop snapshots for pads that went away.
    for (const padIndex of [...this.padStates.keys()]) {
      if (!seen.has(padIndex)) this.padStates.delete(padIndex);
    }
    // Free slots held by disconnected pads.
    for (const padIndex of [...this.padAssignments.keys()]) {
      if (!seen.has(padIndex)) {
        this.padAssignments.delete(padIndex);
        changed = true;
      }
    }

    for (const [padIndex, pad] of seen) {
      let slot = this.padAssignments.get(padIndex);
      if (slot === undefined) {
        slot = this._claimSlot(pad.id);
        if (slot === null) continue; // Ignore extra pads beyond four players.
        this.padAssignments.set(padIndex, slot);
        this.padSlotById.set(pad.id ?? '', slot);
        changed = true;
      }
      const prev = this.padStates.get(padIndex);
      this.padStates.set(padIndex, this._snapshotPad(padIndex, pad, prev));
    }

    return changed;
  }

  _claimSlot(controllerId) {
    const key = controllerId ?? '';
    const used = new Set(this.padAssignments.values());
    const preferred = this.padSlotById.get(key);
    if (preferred !== undefined && preferred < MAX_PLAYERS && !used.has(preferred)) {
      return preferred;
    }
    for (let slot = 0; slot < MAX_PLAYERS; slot++) {
      if (!used.has(slot)) return slot;
    }
    return null;
  }

  _snapshotPad(padIndex, pad, prev) {
    const rawButtons =
      pad.buttons && typeof pad.buttons.length === 'number' ? pad.buttons : [];
    const values = [];
    const pressed = [];
    for (let i = 0; i < rawButtons.length; i++) {
      const button = rawButtons[i];
      let value = 0;
      let pressedFlag = false;
      if (typeof button === 'number') {
        value = clamp(button, 0, 1);
        pressedFlag = value >= BUTTON_PRESSED;
      } else if (button) {
        pressedFlag = button.pressed === true;
        if (typeof button.value === 'number') value = clamp(button.value, 0, 1);
        else if (pressedFlag) value = 1;
      }
      values.push(value);
      pressed.push(pressedFlag || value >= BUTTON_PRESSED);
    }

    const rawAxes = pad.axes && typeof pad.axes.length === 'number' ? pad.axes : [];
    const axes = [0, 0, 0, 0];
    for (let i = 0; i < axes.length; i++) {
      axes[i] = clamp(Number(rawAxes[i]) || 0, -1, 1);
    }

    // Edge-detect confirm buttons against the previous snapshot so holding A
    // through a round does not auto-start the next one.
    if (prev) {
      for (const [buttonIndex, code] of PAD_CONFIRM_EDGES) {
        if (pressed[buttonIndex] && !prev.pressed[buttonIndex]) {
          this.pressed.add(code);
        }
      }
    }

    return {
      index: padIndex,
      id: pad.id ?? '',
      mapping: pad.mapping ?? '',
      values,
      pressed,
      axes,
    };
  }

  /** Map (length 4) of pad index currently controlling each player slot. */
  getPadAssignments() {
    const slots = new Array(MAX_PLAYERS).fill(null);
    for (const [padIndex, slot] of this.padAssignments) {
      if (slot >= 0 && slot < MAX_PLAYERS) slots[slot] = padIndex;
    }
    return slots;
  }

  _padInputForPlayer(index) {
    let padIndex = null;
    for (const [candidatePad, slot] of this.padAssignments) {
      if (slot === index) {
        padIndex = candidatePad;
        break;
      }
    }
    if (padIndex === null) return NO_PAD_INPUT;
    const state = this.padStates.get(padIndex);
    if (!state) return NO_PAD_INPUT;

    const value = (button) => state.values[button] ?? 0;
    const stickX = applyDeadzone(state.axes[0]);
    const stickY = applyDeadzone(state.axes[1]);
    const dpadUp = value(PAD_BUTTON.DPAD_UP) >= BUTTON_PRESSED ? 1 : 0;
    const dpadDown = value(PAD_BUTTON.DPAD_DOWN) >= BUTTON_PRESSED ? 1 : 0;
    const dpadLeft = value(PAD_BUTTON.DPAD_LEFT) >= BUTTON_PRESSED ? 1 : 0;
    const dpadRight = value(PAD_BUTTON.DPAD_RIGHT) >= BUTTON_PRESSED ? 1 : 0;

    const forward = Math.max(value(PAD_BUTTON.A), value(PAD_BUTTON.RT), Math.max(0, -stickY), dpadUp);
    const reverse = Math.max(value(PAD_BUTTON.B), value(PAD_BUTTON.LT), Math.max(0, stickY), dpadDown);
    const throttle = clamp(forward - reverse, -1, 1);
    const steer = clamp(stickX + dpadRight - dpadLeft, -1, 1);
    return { throttle, steer };
  }

  // ---- Player input -----------------------------------------------------

  _anyDown(codes) {
    for (const code of codes) if (this.down.has(code)) return true;
    return false;
  }

  /**
   * Merge keyboard and assigned gamepad input for one player slot.
   * @param {number} index player slot
   * @returns {{throttle:number, steer:number, hold:boolean}}
   */
  getPlayerInput(index) {
    let throttle = 0;
    let steer = 0;
    const b = this.bindingsByPlayer.get(index);
    if (b) {
      const up = this._anyDown(b.up) ? 1 : 0;
      const down = this._anyDown(b.down) ? 1 : 0;
      const left = this._anyDown(b.left) ? 1 : 0;
      const right = this._anyDown(b.right) ? 1 : 0;
      throttle = up - down;
      steer = right - left;
    }
    const pad = this._padInputForPlayer(index);
    return {
      throttle: clamp(throttle + pad.throttle, -1, 1),
      steer: clamp(steer + pad.steer, -1, 1),
      hold: false,
    };
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  /** Clear one-frame "just pressed" edges. Call at the end of each frame. */
  endFrame() {
    this.pressed.clear();
  }

  clear() {
    this.down.clear();
    this.pressed.clear();
  }

  destroy() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._onVisibility);
    }
  }
}
