const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

function isInteractiveTarget(target) {
  return Boolean(
    target &&
      typeof target.closest === 'function' &&
      target.closest('button, a, input, select, textarea, [contenteditable="true"]'),
  );
}

/**
 * Keyboard input with simultaneous key support. Bindings are stored per
 * player slot, so extra players only need another entry in PLAYER_DEFS.
 */
export class InputManager {
  constructor() {
    this.down = new Set();
    this.pressed = new Set();
    this.bindingsByPlayer = new Map();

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

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  addPlayer(index, controls) {
    this.bindingsByPlayer.set(index, { ...controls });
  }

  /**
   * @param {number} index player slot
   * @returns {{throttle:number, steer:number, hold:boolean}}
   */
  getPlayerInput(index) {
    const b = this.bindingsByPlayer.get(index);
    if (!b) return { throttle: 0, steer: 0, hold: false };
    const up = this.down.has(b.up) ? 1 : 0;
    const down = this.down.has(b.down) ? 1 : 0;
    const left = this.down.has(b.left) ? 1 : 0;
    const right = this.down.has(b.right) ? 1 : 0;
    return { throttle: up - down, steer: right - left, hold: false };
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
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
