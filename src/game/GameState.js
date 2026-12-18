import { MATCH } from '../config.js';

export const Phase = Object.freeze({
  MENU: 'menu',
  COUNTDOWN: 'countdown',
  PLAYING: 'playing',
  FINISHING: 'finishing',
  ROUND_OVER: 'round-over',
  RESULTS: 'results',
});

/**
 * Pure round/series state machine. One round runs
 * countdown -> playing -> finishing -> round-over; the round-over beat either
 * leads into the next round's countdown or into the series results.
 *
 * It emits simple events while ticking:
 *   { type: 'countdown', value: 3|2|1, label: '3' }
 *   { type: 'go' }
 *   { type: 'roundOver' }       // finishing beat done, round result is final
 *   { type: 'roundBreakOver' }  // interstitial done: next round or results
 */
export class GameState {
  constructor() {
    this.phase = Phase.MENU;
    this.countdownElapsed = 0;
    this.countdownShown = -1;
    this.finishElapsed = 0;
    this.roundElapsed = 0;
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
    this.roundElapsed = 0;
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

  /**
   * Leave the round break.
   * @param {boolean} toResults true to show the series results, false for the next round
   */
  endRoundBreak(toResults) {
    if (this.phase !== Phase.ROUND_OVER) return;
    this.phase = toResults ? Phase.RESULTS : Phase.COUNTDOWN;
    this._resetTimers();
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
      if (this.finishElapsed >= MATCH.FINISH_DELAY) {
        this.phase = Phase.ROUND_OVER;
        this.roundElapsed = 0;
        events.push({ type: 'roundOver' });
      }
    } else if (this.phase === Phase.ROUND_OVER) {
      this.roundElapsed += dt;
      if (this.roundElapsed >= MATCH.ROUND_BREAK) {
        events.push({ type: 'roundBreakOver' });
      }
    }

    return events;
  }
}
