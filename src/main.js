import './styles/main.css';
import { ArenaWorld } from './game/world.js';
import { SoundEngine } from './game/audio.js';
import { PacManGameEngine } from './game/engine.js';
import { DIRS } from './game/maze.js';

const canvas = document.getElementById('game-canvas');
const loadingScreen = document.getElementById('loading-screen');
const loadingBar = document.getElementById('loading-bar');
const loadingPct = document.getElementById('loading-pct');
const popupLayer = document.getElementById('popup-layer');
const srStatus = document.getElementById('sr-status');

const hudScore = document.getElementById('hud-score');
const hudHigh = document.getElementById('hud-high');
const hudLevel = document.getElementById('hud-level');
const hudRemaining = document.getElementById('hud-remaining');
const hudZone = document.getElementById('hud-zone');
const hudLives = document.getElementById('hud-lives');
const hudCam = document.getElementById('hud-cam');
const powerBanner = document.getElementById('power-banner');
const powerTimer = document.getElementById('power-timer');

const btnCamera = document.getElementById('btn-camera');
const btnMute = document.getElementById('btn-mute');
const btnPause = document.getElementById('btn-pause');

const startDialog = document.getElementById('start-dialog');
const pauseDialog = document.getElementById('pause-dialog');
const gameoverDialog = document.getElementById('gameover-dialog');
const finalScore = document.getElementById('final-score');
const finalHigh = document.getElementById('final-high');
const finalLevel = document.getElementById('final-level');

const sound = new SoundEngine();

const world = new ArenaWorld(canvas, (pct) => {
  loadingBar.style.width = `${pct}%`;
  loadingPct.textContent = `${pct}%`;
});

let lastLives = -1;
let lastLevel = -1;

const engine = new PacManGameEngine(world, sound, {
  onReady(info) {
    loadingScreen.hidden = true;
    updateHud(info);
    hudCam.textContent = info.cameraMode;
    startDialog.showModal();
  },
  onHudUpdate(info) {
    updateHud(info);
  },
  onCameraChange(mode) {
    hudCam.textContent = mode;
    srStatus.textContent = `Camera mode switched to ${mode}`;
  },
  onPauseChange(paused) {
    if (paused && !pauseDialog.open) {
      pauseDialog.showModal();
    } else if (!paused && pauseDialog.open) {
      pauseDialog.close('resume');
    }
  },
  onPopup(x, y, text) {
    const el = document.createElement('div');
    el.className = 'score-popup';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.textContent = text;
    popupLayer.appendChild(el);
    setTimeout(() => el.remove(), 950);
  },
  onGameOver(info) {
    finalScore.textContent = String(info.score);
    finalHigh.textContent = String(info.highScore);
    finalLevel.textContent = String(info.level);
    gameoverDialog.showModal();
  },
});

function updateHud(info) {
  hudScore.textContent = String(info.score);
  hudHigh.textContent = String(info.highScore);
  hudLevel.textContent = String(info.level);
  hudRemaining.textContent = String(info.remaining);
  if (info.zone) hudZone.textContent = info.zone;
  hudLives.textContent = info.lives > 0 ? '●'.repeat(info.lives) : '0';

  if (info.frightened > 0) {
    powerBanner.hidden = false;
    powerTimer.textContent = `${info.frightened.toFixed(1)}s`;
  } else {
    powerBanner.hidden = true;
  }

  if (info.lives !== lastLives || info.level !== lastLevel) {
    lastLives = info.lives;
    lastLevel = info.level;
    srStatus.textContent = `Sector ${info.level}, Score ${info.score}, Lives ${info.lives}`;
  }
}

// Dialog lifecycle handlers
startDialog.addEventListener('close', () => {
  const val = startDialog.returnValue;
  startDialog.returnValue = '';
  if (val === 'play') {
    engine.startNewGame();
  }
});

pauseDialog.addEventListener('close', () => {
  const val = pauseDialog.returnValue;
  pauseDialog.returnValue = '';
  if (val === 'restart') {
    engine.startNewGame();
  } else {
    engine.setPaused(false);
  }
});

gameoverDialog.addEventListener('close', () => {
  const val = gameoverDialog.returnValue;
  gameoverDialog.returnValue = '';
  if (val === 'retry') {
    engine.startNewGame();
  }
});

// HUD button actions
btnCamera.addEventListener('click', () => {
  engine.cycleCameraMode();
});

btnMute.addEventListener('click', () => {
  sound.unlock();
  const nextMuted = !sound.muted;
  sound.setMuted(nextMuted);
  btnMute.setAttribute('aria-pressed', String(nextMuted));
  btnMute.textContent = nextMuted ? 'SOUND: OFF' : 'SOUND: ON';
});

btnPause.addEventListener('click', () => {
  if (engine.state === 'PLAYING' || engine.state === 'PAUSED') {
    engine.togglePause();
  }
});

// Keyboard controls
window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
    if (!startDialog.open && !pauseDialog.open && !gameoverDialog.open) {
      e.preventDefault();
    }
  }

  if (key === 'arrowup' || key === 'w') {
    engine.queueDirection(DIRS.UP);
  } else if (key === 'arrowdown' || key === 's') {
    engine.queueDirection(DIRS.DOWN);
  } else if (key === 'arrowleft' || key === 'a') {
    engine.queueDirection(DIRS.LEFT);
  } else if (key === 'arrowright' || key === 'd') {
    engine.queueDirection(DIRS.RIGHT);
  } else if (key === 'c') {
    engine.cycleCameraMode();
  } else if (key === 'm') {
    btnMute.click();
  } else if (key === 'p') {
    if (engine.state === 'PLAYING' || engine.state === 'PAUSED') {
      engine.togglePause();
    }
  }
});

// Touch D-Pad controls
for (const btn of document.querySelectorAll('.dpad-btn')) {
  const dirName = btn.getAttribute('data-dir');
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    engine.queueDirection(DIRS[dirName]);
  });
}

// Swipe gesture controls on canvas (when not in ORBIT mode)
let touchStartX = 0;
let touchStartY = 0;
canvas.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
  },
  { passive: true }
);

canvas.addEventListener(
  'touchend',
  (e) => {
    if (engine.getCameraMode() === 'ORBIT' || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.hypot(dx, dy) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      engine.queueDirection(dx > 0 ? DIRS.RIGHT : DIRS.LEFT);
    } else {
      engine.queueDirection(dy > 0 ? DIRS.DOWN : DIRS.UP);
    }
  },
  { passive: true }
);

window.addEventListener('resize', () => world.resize());

engine.init().catch((err) => {
  loadingPct.textContent = `Failed to load 3D arena: ${err.message}`;
  console.error(err);
});
