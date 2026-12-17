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
    this.handlers = {};
    this.hudBadges = new Map();
    this._countdownTimer = null;

    const $ = (id) => document.getElementById(id);
    this.loading = $('loading');
    this.menu = $('screen-menu');
    this.menuCards = $('menu-player-cards');
    this.modeButtons = [...document.querySelectorAll('#mode-select .mode-btn')];
    this.hud = $('hud');
    this.hudBadgesRoot = $('hud-badges');
    this.countdown = $('countdown');
    this.countdownValue = $('countdown-value');
    this.countdownKicker = document.querySelector('.countdown-kicker');
    this.results = $('screen-results');
    this.resultsCard = this.results.querySelector('.results-card');
    this.resultsKicker = $('results-kicker');
    this.resultsTitle = $('results-title');
    this.resultsSub = $('results-sub');
    this.soundToggle = $('sound-toggle');
    this.soundLabel = $('sound-label');
    this.fatal = $('fatal');

    this._wireButtons();
    this.setRoster(this.players, this.count);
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
        this.handlers.onSelectPlayers?.(Number(button.dataset.count));
      });
    }
  }

  /** Rebuild the menu cards and HUD badges for the active roster. */
  setRoster(players, count) {
    this.players = players;
    this.count = count;
    this.menu.dataset.count = String(count);
    this.hudBadgesRoot.dataset.count = String(count);
    for (const button of this.modeButtons) {
      const active = Number(button.dataset.count) === count;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    this._buildMenuCards(players);
    this._buildHudBadges(players);
  }

  _buildMenuCards(players) {
    this.menuCards.replaceChildren();
    for (const player of players) {
      const card = make('article', 'player-card');
      card.dataset.player = player.id;
      card.style.setProperty('--pc', player.color);
      card.style.setProperty('--pcl', player.lightColor);

      const info = make('div', 'pc-info');
      const tagRow = make('div', 'pc-tag-row');
      tagRow.append(make('span', 'pc-tag', player.label), make('span', 'pc-name', player.name));
      info.append(tagRow, make('span', 'pc-role', player.role ?? 'DRIVE·REVERSE·STEER'));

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

      card.append(info, grid);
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
      const name = make('span', 'hud-name', player.name);
      const status = make('span', 'hud-status', 'ALIVE');
      meta.append(name, status);
      badge.append(tag, meta);
      this.hudBadgesRoot.append(badge);
      this.hudBadges.set(player.id, { badge, status });
    }
  }

  // ---- Screens ---------------------------------------------------------

  showMenu() {
    this._clearCountdown();
    this._hide(this.loading);
    this._hide(this.hud);
    this._hide(this.results);
    this._hide(this.countdown);
    this._show(this.menu);
    this._resetHud();
  }

  beginMatch() {
    this._clearCountdown();
    this._hide(this.loading);
    this._hide(this.menu);
    this._hide(this.results);
    this._hide(this.countdown);
    this._show(this.hud);
    this._resetHud();
  }

  _resetHud() {
    for (const { badge, status } of this.hudBadges.values()) {
      badge.classList.remove('is-out', 'is-winner');
      status.textContent = 'ALIVE';
    }
  }

  showCountdown(label, kind = 'count') {
    window.clearTimeout(this._countdownTimer);
    this._show(this.countdown);
    this.countdownKicker.textContent = kind === 'go' ? 'SMASH TIME!' : 'GET READY';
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

  showResults({ winner = null, isDraw = false }) {
    this._clearCountdown();
    this._hide(this.hud);
    this._hide(this.menu);
    this._hide(this.countdown);

    if (isDraw || !winner) {
      this.resultsCard.style.setProperty('--wc', 'var(--yellow)');
      this.resultsCard.style.setProperty('--wcl', 'var(--yellow)');
      this.resultsKicker.textContent = 'DOUBLE KNOCKOUT';
      this.resultsTitle.textContent = 'DRAW!';
      this.resultsSub.textContent = 'NOBODY KEPT THEIR WHEELS IN THE BOWL';
    } else {
      this.resultsCard.style.setProperty('--wc', winner.color);
      this.resultsCard.style.setProperty('--wcl', winner.lightColor);
      this.resultsKicker.textContent = 'LAST CAR IN THE BOWL';
      this.resultsTitle.textContent = `${winner.label} WINS!`;
      this.resultsSub.textContent = `${winner.name} TAKES THE BOWL`;
    }

    this._show(this.results);
  }

  setSoundMuted(muted) {
    this.soundToggle.classList.toggle('is-muted', muted);
    this.soundToggle.setAttribute('aria-pressed', String(muted));
    this.soundToggle.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    this.soundLabel.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
  }

  showFatal(error) {
    const message = error && error.message ? error.message : String(error ?? 'Unknown error');
    this._clearCountdown();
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

  _show(el) {
    el.classList.remove('hidden');
  }

  _hide(el) {
    el.classList.add('hidden');
  }
}
