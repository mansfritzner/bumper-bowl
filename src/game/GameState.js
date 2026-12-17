import { MATCH } from '../config.js';

export const Phase = Object.freeze({
  MENU: 'menu',
  COUNTDOWN: 'countdown',
  PLAYING: 'playing',
  FINISHING: 'finishing',
  RESULTS: 'results',
});

/**
 * Pure match state machine. It emits simple events while ticking:
 *   { type: 'countdown', value: 3|2|1, label: '3' }
 *   { type: 'go' }
 *   { type: 'results', result }
 */
export class GameState {
  constructor() {
    this.phase = Phase.MENU;
    this.countdownElapsed = 0;
    this.countdownShown = -1;
    this.finishElapsed = 0;
    this.result = null;
  }

  toMenu() {
    this.phase = Phase.MENU;
    this.result = null;
    this._resetTimers();
  }

  startCountdown() {
    this.phase = Phase.COUNTDOWN;
    this.result = null;
    this._resetTimers();
  }

  _resetTimers() {
    this.countdownElapsed = 0;
    this.countdownShown = -1;
    this.finishElapsed = 0;
  }

  /**
   * Freeze the round once a winner (or a simultaneous draw) is known.
   * @param {{winnerId: string|null, isDraw: boolean}} result
   */
  declareResult(result) {
    if (this.phase !== Phase.PLAYING && this.phase !== Phase.COUNTDOWN) return;
    this.result = result;
    this.phase = Phase.FINISHING;
    this.finishElapsed = 0;
  }

  tick(dt) {
    const events = [];

    if (this.phase === Phase.COUNTDOWN) {
      this.countdownElapsed += dt;
      const step = Math.min(
        MATCH.COUNTDOWN_STEPS - 1,
        Math.floor(this.countdownElapsed / MATCH.COUNTDOWN_STEP),
      );
      while (this.countdownShown < step) {
        this.countdownShown++;
        const value = MATCH.COUNTDOWN_STEPS - this.countdownShown;
        events.push({ type: 'countdown', value, label: String(value) });
      }
      const total = MATCH.COUNTDOWN_STEP * MATCH.COUNTDOWN_STEPS;
      if (this.countdownElapsed >= total) {
        this.phase = Phase.PLAYING;
        events.push({ type: 'go' });
      }
    } else if (this.phase === Phase.FINISHING) {
      this.finishElapsed += dt;
      if (this.finishElapsed >= MATCH.FINISH_DELAY + MATCH.RESULT_DELAY) {
        this.phase = Phase.RESULTS;
        events.push({ type: 'results', result: this.result });
      }
    }

    return events;
  }
}
