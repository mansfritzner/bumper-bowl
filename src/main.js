import '@fontsource/bungee';
import '@fontsource/press-start-2p';
import './styles.css';

import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER_DEFS, SIMULATION } from './config.js';
import { PhysicsWorld } from './physics/PhysicsWorld.js';
import { GameRenderer } from './rendering/GameRenderer.js';
import { InputManager } from './game/InputManager.js';
import { AudioManager } from './game/AudioManager.js';
import { UIManager } from './ui/UIManager.js';
import { Game } from './game/Game.js';
import { Settings } from './game/Settings.js';

async function boot() {
  const ui = new UIManager(PLAYER_DEFS);

  try {
    await RAPIER.init();

    const canvas = document.getElementById('game-canvas');
    const renderer = new GameRenderer(canvas);
    const physics = new PhysicsWorld(RAPIER);
    const input = new InputManager();
    const settings = new Settings();
    const audio = new AudioManager(settings.muted);

    const game = new Game({ renderer, physics, input, audio, ui, settings });

    if (import.meta.env.DEV) {
      window.__BUMPER_BOWL__ = game;
    }

    let last = performance.now();
    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = Math.min(Math.max((now - last) / 1000, 0), SIMULATION.MAX_FRAME_DT);
      last = now;
      game.update(dt);
    };
    requestAnimationFrame(frame);
  } catch (error) {
    console.error('Bumper Bowl failed to start:', error);
    ui.showFatal(error);
  }
}

boot();
