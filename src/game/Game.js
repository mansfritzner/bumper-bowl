import { ARENA, clamp } from '../arena/profile.js';
import { CAR, MATCH, PALETTE, PLAYER_DEFS, SIMULATION } from '../config.js';
import { Vehicle, HOLD_INPUT } from '../physics/Vehicle.js';
import { PlayerManager, computeResult } from './PlayerManager.js';
import { Series } from './Series.js';
import { GameState, Phase } from './GameState.js';

/**
 * Match orchestrator. Connects input, physics, rendering, audio and UI while
 * keeping each of those systems independent and replaceable.
 */
export class Game {
  constructor({ renderer, physics, input, audio, ui }) {
    this.renderer = renderer;
    this.physics = physics;
    this.input = input;
    this.audio = audio;
    this.ui = ui;

    this.players = new PlayerManager(PLAYER_DEFS);
    this.series = new Series(MATCH.ROUNDS_TO_WIN, this.players.players);
    this.state = new GameState();
    this.roundOutcome = null;
    this.accumulator = 0;

    // Create every car up front (cheap at this scale). Cars outside the
    // selected roster are parked out of sight with their colliders off.
    this.vehicles = [];
    this.vehicleById = new Map();
    for (const def of PLAYER_DEFS) {
      this.input.addPlayer(def.index, def.controls);
      const vehicle = new Vehicle(this.physics.createCar(def.id), def);
      this.vehicles.push(vehicle);
      this.vehicleById.set(def.id, vehicle);
      this.renderer.addCar(def);
    }

    this.ui.bind({
      onStart: () => this.startMatch(),
      onRematch: () => this.startMatch(),
      onMenu: () => this.showMenu(true),
      onToggleSound: () => this.toggleSound(),
      onSelectPlayers: (count) => this.setPlayerCount(count),
    });

    this._lastTimerText = null;
    this.ui.setRoster(this.players.players, this.players.count);
    this._enterMenu();
    this.ui.setSoundMuted(this.audio.muted);
  }

  // ---- Menu / match lifecycle -----------------------------------------

  _enterMenu() {
    this.players.reset();
    this.series.reset(this.players.players);
    this.roundOutcome = null;
    this._placeVehiclesForRoster();
    this.state.toMenu();
    this.accumulator = 0;
    this.renderer.resetCars(this.vehicles);
    this.renderer.clearEffects();
    this.renderer.setCameraMode('menu');
    this.ui.showMenu();
    this.audio.updateEngines(this.vehicles, false);
  }

  showMenu(withSound = false) {
    if (withSound) this.audio.click();
    this._enterMenu();
  }

  /**
   * Change the roster size from the main menu. Active cars snap to their
   * spawn spots for that layout; the rest are parked out of sight.
   */
  setPlayerCount(count) {
    if (this.state.phase !== Phase.MENU) return;
    if (!this.players.setCount(count)) return;
    this.series.reset(this.players.players);
    this.roundOutcome = null;
    this.audio.click();
    this.ui.setRoster(this.players.players, this.players.count);
    this._placeVehiclesForRoster();
    this.renderer.resetCars(this.vehicles);
    this.renderer.clearEffects();
  }

  _placeVehiclesForRoster() {
    const activeIds = new Set(this.players.players.map((player) => player.id));
    for (const player of this.players.players) {
      const vehicle = this.vehicleById.get(player.id);
      vehicle.reset(player.spawn.x, player.spawn.z, player.spawn.yaw);
    }
    for (const vehicle of this.vehicles) {
      if (!activeIds.has(vehicle.id)) vehicle.park();
    }
  }

  startMatch() {
    if (this.state.phase !== Phase.MENU && this.state.phase !== Phase.RESULTS) return;
    this.audio.click();
    this.series.reset(this.players.players);
    this.roundOutcome = null;
    this.players.reset();
    this._placeVehiclesForRoster();
    this.renderer.resetCars(this.vehicles);
    this.renderer.clearEffects();
    this.ui.beginMatch(this.players.players, this.series.roundNumber);
    this.state.startCountdown();
    this.renderer.setCameraMode('game');
    this._lastTimerText = null;
    this.accumulator = 0;
  }

  toggleSound() {
    const muted = this.audio.toggleMute();
    this.ui.setSoundMuted(muted);
    if (!muted) this.audio.click();
  }

  // ---- Per-frame update ------------------------------------------------

  update(dt) {
    this._handleGlobalKeys();

    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= SIMULATION.FIXED_DT && steps < SIMULATION.MAX_STEPS_PER_FRAME) {
      this.fixedUpdate(SIMULATION.FIXED_DT);
      this.accumulator -= SIMULATION.FIXED_DT;
      steps++;
    }
    if (steps === SIMULATION.MAX_STEPS_PER_FRAME) {
      this.accumulator = Math.min(this.accumulator, SIMULATION.FIXED_DT);
    }

    const phase = this.state.phase;
    const winnerPos = this._winnerPosition();
    this.renderer.render(dt, {
      phase,
      vehicles: this.vehicles,
      winnerPosition: winnerPos,
    });

    this.audio.updateEngines(this.vehicles, phase === Phase.PLAYING);
    this.input.endFrame();
  }

  _handleGlobalKeys() {
    if (this.input.wasPressed('KeyM')) this.toggleSound();

    const phase = this.state.phase;
    if (this.input.wasPressed('Enter') || this.input.wasPressed('NumpadEnter')) {
      if (phase === Phase.MENU || phase === Phase.RESULTS) this.startMatch();
    } else if (this.input.wasPressed('KeyR') && phase === Phase.RESULTS) {
      this.startMatch();
    }
  }

  // ---- Fixed-step simulation ------------------------------------------

  fixedUpdate(dt) {
    const events = this.state.tick(dt);
    this._handleStateEvents(events);

    const playing = this.state.phase === Phase.PLAYING;

    for (let i = 0; i < this.vehicles.length; i++) {
      const vehicle = this.vehicles[i];
      const player = this.players.get(i);
      if (!player || !vehicle.active || !player.alive) {
        vehicle.step(dt, null);
        continue;
      }
      if (playing) {
        const raw = this.input.getPlayerInput(player.index);
        vehicle.step(dt, { throttle: raw.throttle, steer: raw.steer, hold: false });
        if (vehicle.consumeBoost()) this._handleBoost(vehicle);
      } else {
        // Countdown, finishing, round break and results: keep the car planted.
        vehicle.step(dt, HOLD_INPUT);
      }
    }

    // Capture the exact velocities entering the solver for collision impulses.
    for (const vehicle of this.vehicles) vehicle.capturePrevVelocity();

    const collisions = this.physics.step();

    const phase = this.state.phase;
    if (phase === Phase.PLAYING) {
      this._handleCollisions(collisions);
    }
    // Keep checking eliminations during the finishing beat: if the surviving
    // car was already flying off the lip when its rival fell, that is a draw.
    if (phase === Phase.PLAYING || phase === Phase.FINISHING) {
      this._checkEliminations();
    }
  }

  _handleStateEvents(events) {
    for (const event of events) {
      if (event.type === 'countdown') {
        this.ui.showCountdown(event.label, 'count', this.series.roundNumber);
        this.audio.countdown(event.value);
      } else if (event.type === 'go') {
        this.ui.showCountdown('GO!', 'go');
        this.audio.go();
      } else if (event.type === 'roundOver') {
        const finalResult = this._computeResult();
        this.state.result = finalResult;
        this._awardRound(finalResult);
      } else if (event.type === 'roundBreakOver') {
        this._startNextRound();
      }
    }
  }

  _handleBoost(vehicle) {
    const player = vehicle.player;
    const pos = vehicle.getPosition();
    this.audio.boost();
    this.renderer.pulseBoost();
    this.renderer.addShake(0.12);
    this.renderer.emitBurst(
      { x: pos.x, y: pos.y + 0.5, z: pos.z },
      [PALETTE.cyan, PALETTE.yellow, PALETTE.cream, player.lightColor],
      14,
      0.5,
      5,
    );
  }

  _handleCollisions(collisions) {
    for (const collision of collisions) {
      const a = this.vehicleById.get(collision.a);
      const b = this.vehicleById.get(collision.b);
      if (!a || !b || a.eliminated || b.eliminated) continue;

      const impact = this.physics.resolveCarImpact(a, b, CAR.bumperRestitution);
      if (!impact) continue;

      const strength = clamp((impact.approach - 3) / 34, 0, 1.15);
      if (impact.approach > 2.5) {
        this.audio.hit(strength);
        this.renderer.addShake(0.1 + strength * 0.58);
        if (impact.approach > 6) {
          this.renderer.emitBurst(
            impact.point,
            [PALETTE.yellow, PALETTE.cream, a.player.lightColor, b.player.lightColor],
            6 + Math.round(strength * 12),
            clamp(strength, 0, 1),
            4,
          );
        }
      }
    }
  }

  _checkEliminations() {
    const newlyOut = [];

    for (let i = 0; i < this.players.players.length; i++) {
      const player = this.players.get(i);
      if (!player.alive) continue;
      const vehicle = this.vehicles[i];
      const pos = vehicle.getPosition();
      const r = Math.hypot(pos.x, pos.z);
      const outside = r > ARENA.R_EDGE + 0.22 || pos.y < ARENA.FALL_LIMIT;
      if (!outside) continue;

      newlyOut.push({ index: i, player, pos });
      vehicle.eliminate();
    }

    if (newlyOut.length === 0) return;

    // Everyone leaving in this physics step shares one round number, which
    // lets the result tell "fell first" from "fell together".
    const round = this.players.nextEliminationRound();
    for (const { index, player, pos } of newlyOut) {
      this.players.eliminate(index, round);
      this.ui.markEliminated(player.index);
      this.audio.eliminate();
      this.renderer.addShake(0.45);
      this.renderer.emitBurst(
        { x: pos.x, y: Math.max(pos.y, ARENA.H_EDGE), z: pos.z },
        [player.color, player.lightColor, PALETTE.yellow, PALETTE.cream],
        24,
        0.85,
        8,
      );
    }

    if (this.state.phase === Phase.PLAYING) {
      const alive = this.players.alivePlayers();
      if (alive.length <= 1) {
        const result = this._computeResult();
        this.state.declareResult(result);
        // Provisional: the last car in could still slide out during the
        // finishing beat. It only becomes the winner once results are shown.
        if (result.winnerId) this.ui.markLastOne(result.winnerId);
        this.audio.updateEngines(this.vehicles, false);
      }
    }
  }

  /** Result based on who is still in the bowl right now. */
  _computeResult() {
    return computeResult(this.players.players);
  }

  /**
   * Score the finished round. A win awards a round point and shows the round
   * break banner; the third win ends the series and goes straight to results.
   * A drawn round awards nothing and replays the same round number.
   */
  _awardRound(result) {
    const players = this.players.players;
    const outcome = this.series.recordRound(result);
    this.roundOutcome = outcome;
    const wins = this.series.winsMap(players);
    const winner = outcome.winnerId
      ? players.find((player) => player.id === outcome.winnerId) ?? null
      : null;

    this.audio.updateEngines(this.vehicles, false);

    if (outcome.seriesOver) {
      this.state.endRoundBreak(true);
      this._showResults({ winner, wins, roundNumber: outcome.roundNumber });
      return;
    }

    this.ui.showRoundOver({
      roundNumber: outcome.roundNumber,
      winner,
      isDraw: outcome.isDraw,
      players,
      wins,
    });

    if (winner) {
      this.audio.roundWin();
      const vehicle = this.vehicleById.get(winner.id);
      if (vehicle && !vehicle.eliminated) {
        const p = vehicle.getPosition();
        this.renderer.emitBurst(
          { x: p.x, y: p.y + 1.1, z: p.z },
          [winner.color, winner.lightColor, PALETTE.yellow, PALETTE.cream],
          22,
          0.65,
          8,
        );
      }
    } else {
      this.audio.draw();
    }
  }

  /** Reset the bowl for the next round without touching the series score. */
  _startNextRound() {
    this.players.reset();
    this._placeVehiclesForRoster();
    this.renderer.resetCars(this.vehicles);
    this.renderer.clearEffects();
    this.audio.updateEngines(this.vehicles, false);
    this.state.endRoundBreak(false);
    this.ui.beginRound(this.series.roundNumber);
    this._lastTimerText = null;
    this.accumulator = 0;
  }

  _showResults({ winner, wins, roundNumber }) {
    this.renderer.setCameraMode('results');
    this.ui.showResults({
      winner,
      players: this.players.players,
      wins,
      target: this.series.target,
      roundNumber,
    });

    this.audio.win();
    const vehicle = winner ? this.vehicleById.get(winner.id) : null;
    if (vehicle && !vehicle.eliminated) {
      const p = vehicle.getPosition();
      this.renderer.emitBurst(
        { x: p.x, y: p.y + 1.2, z: p.z },
        [winner.color, winner.lightColor, PALETTE.yellow, PALETTE.cyan, PALETTE.cream],
        46,
        0.8,
        11,
      );
    }
  }

  _winnerPosition() {
    const result = this.state.result;
    if (!result || !result.winnerId) return null;
    const vehicle = this.vehicleById.get(result.winnerId);
    if (!vehicle || vehicle.eliminated) return null;
    return vehicle.getPosition();
  }

  // ---- Introspection (used by automated checks during development) -----

  getDebugState() {
    return {
      phase: this.state.phase,
      playerCount: this.players.count,
      countdownElapsed: this.state.countdownElapsed,
      finishElapsed: this.state.finishElapsed,
      roundElapsed: this.state.roundElapsed,
      result: this.state.result,
      roundOutcome: this.roundOutcome,
      series: {
        target: this.series.target,
        round: this.series.roundNumber,
        wins: this.series.winsMap(this.players.players),
        roundsPlayed: this.series.roundsPlayed,
        championId: this.series.championId,
      },
      countdownStep: this.state.countdownShown,
      players: this.players.players.map((p) => ({
        id: p.id,
        label: p.label,
        alive: p.alive,
        eliminatedAt: p.eliminatedAt,
      })),
      cars: this.vehicles.map((v) => ({
        id: v.id,
        active: v.active,
        pos: v.getPosition(),
        vel: v.getVelocity(),
        speed: v.speed,
        forwardSpeed: v.forwardSpeed,
        lateralSpeed: v.lateralSpeed,
        grounded: v.grounded,
        yaw: v.yaw,
        eliminated: v.eliminated,
        boostTimer: v.boostTimer,
        boostArmed: v.boostArmed,
      })),
      matchConfig: {
        countdownStep: MATCH.COUNTDOWN_STEP,
        finishDelay: MATCH.FINISH_DELAY,
        roundsToWin: MATCH.ROUNDS_TO_WIN,
        roundBreak: MATCH.ROUND_BREAK,
      },
    };
  }
}
