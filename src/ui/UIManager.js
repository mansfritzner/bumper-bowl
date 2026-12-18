import { MATCH } from '../config.js';

const ARROW_GLYPHS = {
  UP: '▲',
  DOWN: '▼',
  LEFT: '◀',
  RIGHT: '▶',
};

function make(tag, className = '', text = null) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== null) el.textContent = text;
  return el;
}

/**
 * DOM overlay controller. It knows nothing about physics or Three.js: the Game
 * calls simple methods such as showCountdown() / markEliminated() / showResults().
 */
export class UIManager {
  constructor(playerDefs) {
    this.allDefs = playerDefs;
    this.players = playerDefs.slice(0, 2);
    this.count = this.players.length;
    this.mode = this.count;
    this.padAssignments = [];
    this.roundsToWin = MATCH.ROUNDS_TO_WIN;
    this.handlers = {};
    this.hudBadges = new Map();
    this.padBadges = new Map();
    this._countdownTimer = null;

    const $ = (id) => document.getElementById(id);
    this.loading = $('loading');
    this.menu = $('screen-menu');
    this.menuCards = $('menu-player-cards');
    this.modeButtons = [...document.querySelectorAll('#mode-select .mode-btn')];
    this.hud = $('hud');
    this.hudChip = $('hud-chip');
    this.hudBadgesRoot = $('hud-badges');
    this.countdown = $('countdown');
    this.countdownValue = $('countdown-value');
    this.countdownKicker = document.querySelector('.countdown-kicker');
    this.roundBanner = $('round-banner');
    this.roundKicker = $('round-kicker');
    this.roundTitle = $('round-title');
    this.roundScore = $('round-score');
    this.results = $('screen-results');
    this.resultsCard = this.results.querySelector('.results-card');
    this.resultsKicker = $('results-kicker');
    this.resultsTitle = $('results-title');
    this.resultsSub = $('results-sub');
    this.resultsScore = $('results-score');
    this.soundToggle = $('sound-toggle');
    this.soundLabel = $('sound-label');
    this.fatal = $('fatal');

    this._wireButtons();
    this.setRoster(this.players, this.count, this.mode);
  }

  bind(handlers) {
    this.handlers = handlers;
  }

  _wireButtons() {
    const wire = (id, name) => {
      const el = document.getElementById(id);
      el.addEventListener('click', (event) => {
        // Returning focus to the page avoids Space/Enter re-clicking a hidden button.
        event.currentTarget.blur();
        this.handlers[name]?.();
      });
    };
    wire('start-button', 'onStart');
    wire('rematch-button', 'onRematch');
    wire('menu-button', 'onMenu');
    this.soundToggle.addEventListener('click', (event) => {
      event.currentTarget.blur();
      this.handlers.onToggleSound?.();
    });
    for (const button of this.modeButtons) {
      button.addEventListener('click', (event) => {
        event.currentTarget.blur();
        this.handlers.onSelectMode?.(Number(button.dataset.count));
      });
    }
  }

  /** Rebuild the menu cards and HUD badges for the active roster. */
  setRoster(players, count, mode = count) {
    this.players = players;
    this.count = count;
    this.mode = mode;
    this.menu.dataset.count = String(count);
    this.menu.dataset.mode = String(mode);
    this.hudBadgesRoot.dataset.count = String(count);
    for (const button of this.modeButtons) {
      const active = Number(button.dataset.count) === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this._buildMenuCards(players);
    this._buildHudBadges(players);
    this._applyPadAssignments();
    // Switching from a taller 4P layout to 2P/3P used to leave the menu scrolled.
    this.menu.scrollTop = 0;
    this.menu.scrollLeft = 0;
  }

  /** Map (length 4) of gamepad index per player slot, or null when none. */
  setPadAssignments(assignments) {
    this.padAssignments = Array.isArray(assignments) ? assignments.slice() : [];
    this._applyPadAssignments();
  }

  _applyPadAssignments() {
    for (const [id, el] of this.padBadges) {
      const player = this.players.find((p) => p.id === id);
      const assigned = Boolean(player && !player.bot && this.padAssignments[player.index] != null);
      el.hidden = !assigned;
    }
  }

  _buildMenuCards(players) {
    this.menuCards.replaceChildren();
    this.padBadges.clear();
    for (const player of players) {
      const card = make('article', `player-card${player.bot ? ' is-bot' : ''}`);
      card.dataset.player = player.id;
      card.style.setProperty('--pc', player.color);
      card.style.setProperty('--pcl', player.lightColor);

      const info = make('div', 'pc-info');
      const tagRow = make('div', 'pc-tag-row');
      tagRow.append(make('span', 'pc-tag', player.label), make('span', 'pc-name', player.name));
      if (player.bot) {
        tagRow.append(make('span', 'pc-cpu-tag', 'CPU'));
      } else {
        const pad = make('span', 'pc-pad', 'PAD');
        pad.hidden = true;
        this.padBadges.set(player.id, pad);
        tagRow.append(pad);
      }
      info.append(tagRow, make('span', 'pc-role', player.bot ? 'AI DRIVER' : player.role ?? 'DRIVE·REVERSE·STEER'));

      let right;
      if (player.bot) {
        const panel = make('div', 'bot-panel');
        panel.setAttribute('aria-hidden', 'true');
        const bars = make('span', 'bot-bars');
        bars.append(make('i'), make('i'), make('i'));
        panel.append(make('span', 'bot-chip', 'CPU'), bars);
        right = panel;
      } else {
        const grid = make('div', 'key-grid');
        grid.setAttribute('aria-hidden', 'true');
        const glyph = (hint) => ARROW_GLYPHS[hint] ?? hint;
        const cells = ['', glyph(player.keyHints.up), '', glyph(player.keyHints.left), glyph(player.keyHints.down), glyph(player.keyHints.right)];
        for (const cell of cells) {
          if (cell === '') {
            grid.append(make('span', 'key-spacer'));
          } else {
            const kbd = make('kbd', 'key', cell);
            if (ARROW_GLYPHS[player.keyHints.up] !== undefined) kbd.classList.add('key-arrow');
            grid.append(kbd);
          }
        }
        right = grid;
      }

      card.append(info, right);
      this.menuCards.append(card);
    }
  }

  _buildHudBadges(players) {
    this.hudBadgesRoot.replaceChildren();
    this.hudBadges.clear();
    for (const player of players) {
      const badge = make('div', 'hud-badge');
      badge.dataset.player = player.id;
      badge.style.setProperty('--pc', player.color);
      badge.style.setProperty('--pcl', player.lightColor);

      const tag = make('span', 'hud-pc', player.label);
      const meta = make('div', 'hud-meta');
      const name = make('span', 'hud-name', player.bot ? `${player.name} · CPU` : player.name);
      const sub = make('div', 'hud-sub');
      const status = make('span', 'hud-status', 'ALIVE');
      const pips = make('span', 'hud-pips');
      pips.setAttribute('aria-hidden', 'true');
      const pipEls = [];
      for (let i = 0; i < this.roundsToWin; i++) {
        const pip = make('i', 'hud-pip');
        pips.append(pip);
        pipEls.push(pip);
      }
      sub.append(status, pips);
      meta.append(name, sub);
      badge.append(tag, meta);
      this.hudBadgesRoot.append(badge);
      this.hudBadges.set(player.id, { badge, status, pips: pipEls });
    }
  }

  // ---- Screens ---------------------------------------------------------

  showMenu() {
    this._clearCountdown();
    this._hideRoundBanner();
    this._hide(this.loading);
    this._hide(this.hud);
    this._hide(this.results);
    this._hide(this.countdown);
    this._show(this.menu);
    this._resetHud(1);
  }

  /** Start a fresh series: clear round wins and show the HUD. */
  beginMatch(players, round = 1) {
    this._clearCountdown();
    this._hideRoundBanner();
    this._hide(this.loading);
    this._hide(this.menu);
    this._hide(this.results);
    this._hide(this.countdown);
    this._show(this.hud);
    this._resetHud(round);
    this._setRoundWins({});
  }

  /** Start the next round of the same series, keeping the round-win pips. */
  beginRound(round = 1) {
    this._clearCountdown();
    this._hideRoundBanner();
    this._hide(this.loading);
    this._hide(this.results);
    this._hide(this.countdown);
    this._show(this.hud);
    this._resetHud(round);
  }

  _resetHud(round = 1) {
    for (const { badge, status } of this.hudBadges.values()) {
      badge.classList.remove('is-out', 'is-winner');
      status.textContent = 'ALIVE';
    }
    this._updateHudChip(round);
  }

  _updateHudChip(round) {
    this.hudChip.textContent = `ROUND ${round} · FIRST TO ${this.roundsToWin} WINS`;
  }

  /** Fill each player's round-win pips; optionally pop the newly earned one. */
  _setRoundWins(wins, animateId = null) {
    for (const [id, entry] of this.hudBadges) {
      const count = wins[id] ?? 0;
      entry.pips.forEach((pip, index) => {
        const wasOn = pip.classList.contains('is-on');
        const on = index < count;
        pip.classList.toggle('is-on', on);
        if (on && !wasOn && animateId === id) {
          pip.classList.remove('just-won');
          void pip.offsetWidth;
          pip.classList.add('just-won');
        }
      });
    }
  }

  showCountdown(label, kind = 'count', round = 1) {
    window.clearTimeout(this._countdownTimer);
    this._show(this.countdown);
    this.countdownKicker.textContent =
      kind === 'go' ? 'SMASH TIME!' : round > 1 ? `ROUND ${round} · GET READY` : 'GET READY';
    this.countdownValue.textContent = label;
    this.countdownValue.dataset.kind = kind;
    this.countdownValue.classList.remove('pop');
    // Force a reflow so the pop animation restarts for every number.
    void this.countdownValue.offsetWidth;
    this.countdownValue.classList.add('pop');

    const duration = kind === 'go' ? 880 : 760;
    this._countdownTimer = window.setTimeout(() => {
      this._hide(this.countdown);
      this.countdownValue.classList.remove('pop');
    }, duration);
  }

  markEliminated(index) {
    const player = this.players[index];
    const entry = player ? this.hudBadges.get(player.id) : null;
    if (!entry) return;
    entry.badge.classList.add('is-out');
    entry.badge.classList.remove('is-winner');
    entry.status.textContent = 'OUT!';
  }

  /** Highlight the last car still in the bowl during the finishing beat. */
  markLastOne(playerId) {
    const entry = this.hudBadges.get(playerId);
    if (!entry) return;
    entry.badge.classList.add('is-winner');
    entry.badge.classList.remove('is-out');
    entry.status.textContent = 'LAST ONE IN!';
  }

  /** Show who took the round and the running series score between rounds. */
  showRoundOver({ roundNumber = 1, winner = null, isDraw = false, players = [], wins = {} }) {
    this._setRoundWins(wins, winner?.id ?? null);
    this._updateHudChip(roundNumber);

    const draw = isDraw || !winner;
    this.roundBanner.style.setProperty('--wc', winner ? winner.color : 'var(--yellow)');
    this.roundBanner.style.setProperty('--wcl', winner ? winner.lightColor : 'var(--yellow)');
    this.roundKicker.textContent = `ROUND ${roundNumber}`;
    if (draw) {
      this.roundTitle.textContent = 'DRAW!';
      this.roundScore.textContent = `NOBODY SCORED · REPLAYING ROUND ${roundNumber}`;
    } else {
      this.roundTitle.textContent = `${winner.label} TAKES THE ROUND!`;
      this.roundScore.textContent = this._scoreText(players, wins);
    }

    this._show(this.roundBanner);
    this.roundBanner.classList.remove('show');
    // Force a reflow so the banner animation restarts every round.
    void this.roundBanner.offsetWidth;
    this.roundBanner.classList.add('show');
  }

  showResults({ winner = null, players = [], wins = {}, target = this.roundsToWin, roundNumber = 1 }) {
    this._clearCountdown();
    this._hideRoundBanner();
    this._hide(this.hud);
    this._hide(this.menu);
    this._hide(this.countdown);

    this.resultsTitle.classList.toggle('is-series', Boolean(winner));

    if (!winner) {
      // Defensive fallback: a first-to-N series always produces a champion.
      this.resultsCard.style.setProperty('--wc', 'var(--yellow)');
      this.resultsCard.style.setProperty('--wcl', 'var(--yellow)');
      this.resultsKicker.textContent = 'DOUBLE KNOCKOUT';
      this.resultsTitle.textContent = 'DRAW!';
      this.resultsSub.textContent = 'NOBODY KEPT THEIR WHEELS IN THE BOWL';
      this.resultsScore.replaceChildren();
      this._hide(this.resultsScore);
    } else {
      this.resultsCard.style.setProperty('--wc', winner.color);
      this.resultsCard.style.setProperty('--wcl', winner.lightColor);
      this.resultsKicker.textContent = `SERIES COMPLETE · FIRST TO ${target}`;
      this.resultsTitle.textContent = `${winner.label} WINS THE SERIES!`;
      this.resultsSub.textContent = `${winner.name} TAKES THE BOWL`;
      this._buildScoreChips(players, wins, winner.id);
      this._show(this.resultsScore);
    }

    this._show(this.results);
  }

  _scoreText(players, wins) {
    return players.map((player) => `${player.label} ${wins[player.id] ?? 0}`).join(' · ');
  }

  _buildScoreChips(players, wins, championId) {
    this.resultsScore.replaceChildren();
    for (const player of players) {
      const score = wins[player.id] ?? 0;
      const chip = make('span', `score-chip${player.id === championId ? ' is-champion' : ''}`);
      chip.style.setProperty('--pc', player.color);
      chip.style.setProperty('--pcl', player.lightColor);
      chip.setAttribute('aria-label', `${player.label} ${score} round wins`);
      chip.append(make('span', 'score-tag', player.label), make('span', 'score-num', String(score)));
      this.resultsScore.append(chip);
    }
  }

  setSoundMuted(muted) {
    this.soundToggle.classList.toggle('is-muted', muted);
    this.soundToggle.setAttribute('aria-pressed', String(muted));
    this.soundToggle.setAttribute('aria-label', muted ? 'Unmute sound and music' : 'Mute sound and music');
    this.soundToggle.title = muted ? 'Unmute sound & music (M)' : 'Mute sound & music (M)';
    this.soundLabel.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
  }

  showFatal(error) {
    const message = error && error.message ? error.message : String(error ?? 'Unknown error');
    this._clearCountdown();
    this._hideRoundBanner();
    this._hide(this.loading);
    this._hide(this.menu);
    this._hide(this.hud);
    this._hide(this.results);
    this._hide(this.countdown);
    this.fatal.textContent = `BUMPER BOWL COULD NOT START\n\n${message}\n\nTry reloading the page in a modern browser with WebGL enabled.`;
    this._show(this.fatal);
  }

  // ---- Helpers ---------------------------------------------------------

  _clearCountdown() {
    window.clearTimeout(this._countdownTimer);
    this._countdownTimer = null;
    this.countdownValue.classList.remove('pop');
  }

  _hideRoundBanner() {
    this.roundBanner.classList.add('hidden');
    this.roundBanner.classList.remove('show');
  }

  _show(el) {
    el.classList.remove('hidden');
  }

  _hide(el) {
    el.classList.add('hidden');
  }
}
