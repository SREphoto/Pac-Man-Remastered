import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  DIRS,
  GHOST_EXIT_TARGET,
  GHOST_HOME_CENTER,
  TUNNEL_IZ,
  cellKey,
  cellToWorld,
  chooseBestDirToward,
  getAvailableDirs,
  getZoneName,
  isWalkable,
  oppositeDir,
  worldToCell,
  wrapHorizontalX,
} from './maze.js';

export const CAMERA_MODES = ['TACTICAL', 'ARCADE', 'ORBIT'];

export class PacManGameEngine {
  constructor(world, sound, uiCallbacks) {
    this.world = world;
    this.sound = sound;
    this.ui = uiCallbacks;

    this.state = 'LOADING'; // LOADING | READY | PLAYING | PAUSED | DYING | LEVEL_CLEAR | GAME_OVER
    this.cameraModeIndex = 0;

    this.controls = new OrbitControls(this.world.camera, this.world.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 32;
    this.controls.target.set(0.5, 0.2, 1.0);
    this.controls.enabled = false;

    this.score = 0;
    this.highScore = Number(localStorage.getItem('pacman_remastered_hi') || 0);
    this.lives = 3;
    this.level = 1;
    this.extraLifeAwarded = false;

    this.elapsed = 0;
    this.stateTimer = 0;
    this.frightenedTimer = 0;
    this.ghostCombo = 0;
    this.waveTimer = 0;
    this.isScatter = true;
    this.prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.pacMan = {
      x: 0.5,
      z: 6.5,
      dir: DIRS.LEFT,
      nextDir: DIRS.LEFT,
      yaw: -Math.PI / 2,
      mouthPhase: 0,
      moving: false,
    };

    this.ghostActors = [];
    this.pelletMap = new Map();
    this.totalCollectibles = 0;
    this.collectedCount = 0;

    this._camTargetPos = new THREE.Vector3(0.5, 10.5, 14.0);
    this._camLookTarget = new THREE.Vector3(0.5, 0.3, 4.5);
    this._projVec = new THREE.Vector3();

    this._rafId = 0;
    this._lastTime = 0;
  }

  async init() {
    await this.world.load();
    for (const p of this.world.pelletList) {
      this.pelletMap.set(p.key, p);
    }
    this.totalCollectibles = this.world.pelletList.length + this.world.batteries.size;
    this._resetPositions();
    this.state = 'READY';
    this.ui.onReady({
      score: this.score,
      highScore: this.highScore,
      lives: this.lives,
      level: this.level,
      remaining: this.totalCollectibles,
      total: this.totalCollectibles,
      cameraMode: this.getCameraMode(),
    });
    this._lastTime = performance.now();
    this._loop(this._lastTime);
  }

  getCameraMode() {
    return CAMERA_MODES[this.cameraModeIndex];
  }

  cycleCameraMode() {
    this.cameraModeIndex = (this.cameraModeIndex + 1) % CAMERA_MODES.length;
    const mode = this.getCameraMode();
    this.controls.enabled = mode === 'ORBIT';
    if (mode === 'ORBIT') {
      this.controls.target.set(this.pacMan.x, 0.3, this.pacMan.z);
    }
    this.ui.onCameraChange(mode);
    return mode;
  }

  startNewGame() {
    this.sound.unlock();
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.extraLifeAwarded = false;
    this.collectedCount = 0;
    this.world.resetCollectibles();
    this._resetPositions();
    this.state = 'PLAYING';
    this.sound.playStartJingle();
    this._emitHud();
  }

  togglePause() {
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.ui.onPauseChange(true);
    } else if (this.state === 'PAUSED') {
      this.state = 'PLAYING';
      this.ui.onPauseChange(false);
    }
  }

  setPaused(paused) {
    if (paused && this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.ui.onPauseChange(true);
    } else if (!paused && this.state === 'PAUSED') {
      this.state = 'PLAYING';
      this.ui.onPauseChange(false);
    }
  }

  queueDirection(dir) {
    this.sound.unlock();
    if (!dir || dir === DIRS.NONE) return;
    this.pacMan.nextDir = dir;
  }

  _resetPositions() {
    this.pacMan.x = 0.5;
    this.pacMan.z = 6.5;
    this.pacMan.dir = DIRS.LEFT;
    this.pacMan.nextDir = DIRS.LEFT;
    this.pacMan.yaw = -Math.PI / 2;
    this.pacMan.mouthPhase = 0;
    this.pacMan.moving = false;

    this.frightenedTimer = 0;
    this.ghostCombo = 0;
    this.waveTimer = 0;
    this.isScatter = true;

    this.ghostActors = [
      {
        id: 'blinky',
        x: 0.5,
        z: -1.5,
        dir: DIRS.LEFT,
        mode: 'ACTIVE', // IN_HOUSE | EXITING | ACTIVE | FRIGHTENED | EATEN
        releaseDelay: 0,
        scatterTarget: { ix: 8, iz: -8 },
        lastTurnCell: '-99,-99',
        yaw: -Math.PI / 2,
      },
      {
        id: 'pinky',
        x: -0.5,
        z: 0.5,
        dir: DIRS.UP,
        mode: 'IN_HOUSE',
        releaseDelay: 1.4,
        scatterTarget: { ix: -8, iz: -8 },
        lastTurnCell: '-99,-99',
        yaw: Math.PI,
      },
      {
        id: 'inky',
        x: 0.5,
        z: 0.5,
        dir: DIRS.UP,
        mode: 'IN_HOUSE',
        releaseDelay: 3.8,
        scatterTarget: { ix: 8, iz: 10 },
        lastTurnCell: '-99,-99',
        yaw: Math.PI,
      },
      {
        id: 'clyde',
        x: 1.5,
        z: 0.5,
        dir: DIRS.UP,
        mode: 'IN_HOUSE',
        releaseDelay: 6.4,
        scatterTarget: { ix: -8, iz: 10 },
        lastTurnCell: '-99,-99',
        yaw: Math.PI,
      },
    ];

    this._syncVisuals(0);
  }

  _addScore(pts, worldX = null, worldZ = null, label = null) {
    this.score += pts;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      localStorage.setItem('pacman_remastered_hi', String(this.highScore));
    }
    if (!this.extraLifeAwarded && this.score >= 10000) {
      this.extraLifeAwarded = true;
      this.lives += 1;
      this._spawnPopup(this.pacMan.x, this.pacMan.z, '+1 LIFE!');
    }
    if (worldX !== null && worldZ !== null) {
      this._spawnPopup(worldX, worldZ, label || `+${pts}`);
    }
  }

  _spawnPopup(wx, wz, text) {
    this._projVec.set(wx, 0.9, wz).project(this.world.camera);
    if (this._projVec.z > 1) return;
    const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight;
    this.ui.onPopup(sx, sy, text);
  }

  _emitHud() {
    const cell = worldToCell(this.pacMan.x, this.pacMan.z);
    this.ui.onHudUpdate({
      score: this.score,
      highScore: this.highScore,
      lives: this.lives,
      level: this.level,
      remaining: Math.max(0, this.totalCollectibles - this.collectedCount),
      total: this.totalCollectibles,
      frightened: this.frightenedTimer,
      zone: getZoneName(cell.ix, cell.iz),
    });
  }

  _loop = (now) => {
    this._rafId = requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
    this._lastTime = now;

    this.elapsed += dt;

    if (this.world.ambientMixer && !this.prefersReducedMotion) {
      this.world.ambientMixer.update(dt);
    }

    if (this.state === 'PLAYING') {
      this._updatePlaying(dt);
    } else if (this.state === 'DYING') {
      this.stateTimer -= dt;
      const p = Math.max(0, 1 - this.stateTimer / 1.15);
      this.world.pacManRig.rotation.y += dt * 14;
      const scale = Math.max(0.02, 1 - p);
      this.world.pacManRig.scale.setScalar(scale);
      if (this.stateTimer <= 0) {
        this.world.pacManRig.scale.setScalar(1);
        this.lives -= 1;
        if (this.lives <= 0) {
          this.state = 'GAME_OVER';
          this._emitHud();
          this.ui.onGameOver({
            won: false,
            score: this.score,
            highScore: this.highScore,
            level: this.level,
          });
        } else {
          this._resetPositions();
          this.state = 'PLAYING';
          this._emitHud();
        }
      }
    } else if (this.state === 'LEVEL_CLEAR') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.level += 1;
        this.collectedCount = 0;
        this.world.resetCollectibles();
        this._resetPositions();
        this.state = 'PLAYING';
        this.sound.playStartJingle();
        this._emitHud();
      }
    }

    this.world.updatePelletsVisual(this.elapsed);
    this.world.updateBatteriesVisual(this.elapsed);
    this.world.updateDoors(
      dt,
      [this.pacMan, ...this.ghostActors],
      this.state === 'PLAYING' ? () => this.sound.playDoorOpen() : null
    );
    this._updateCamera(dt);
    this.world.render();
  };

  _updatePlaying(dt) {
    // Scatter / Chase wave cycle
    if (this.frightenedTimer > 0) {
      this.frightenedTimer = Math.max(0, this.frightenedTimer - dt);
      if (this.frightenedTimer === 0) {
        this.ghostCombo = 0;
        for (const g of this.ghostActors) {
          if (g.mode === 'FRIGHTENED') g.mode = 'ACTIVE';
        }
      }
    } else {
      this.waveTimer += dt;
      const cycleLen = this.isScatter ? 6.5 : 18.0;
      if (this.waveTimer >= cycleLen) {
        this.waveTimer = 0;
        this.isScatter = !this.isScatter;
        for (const g of this.ghostActors) {
          if (g.mode === 'ACTIVE') {
            g.dir = oppositeDir(g.dir);
            g.lastTurnCell = '-99,-99';
          }
        }
      }
    }

    this._movePacMan(dt);
    this._checkCollectibles();
    this._moveGhosts(dt);
    this._checkCollisions();
    this._syncVisuals(dt);
    this._emitHud();
  }

  _movePacMan(dt) {
    const baseSpeed = Math.min(5.6, 3.9 + (this.level - 1) * 0.22);
    const speed = this.frightenedTimer > 0 ? baseSpeed * 1.08 : baseSpeed;
    const step = speed * dt;

    const p = this.pacMan;
    const cell = worldToCell(p.x, p.z);
    const center = cellToWorld(cell.ix, cell.iz);

    // Immediate reverse is always responsive
    if (p.nextDir !== DIRS.NONE && p.nextDir === oppositeDir(p.dir)) {
      p.dir = p.nextDir;
    }

    // Try turning at cell center (cornering tolerance)
    if (p.nextDir !== DIRS.NONE && p.nextDir !== p.dir) {
      const distX = Math.abs(p.x - center.x);
      const distZ = Math.abs(p.z - center.z);
      const canTurn =
        p.dir === DIRS.NONE ||
        ((p.dir.dx !== 0 ? distX : distZ) <= Math.max(0.16, step * 1.15));

      if (canTurn) {
        const nx = cell.ix + p.nextDir.dx;
        const nz = cell.iz + p.nextDir.dz;
        if (isWalkable(nx, nz, false)) {
          p.x = center.x;
          p.z = center.z;
          p.dir = p.nextDir;
        }
      }
    }

    // Advance along p.dir if ahead is open
    if (p.dir !== DIRS.NONE) {
      const nextIx = cell.ix + p.dir.dx;
      const nextIz = cell.iz + p.dir.dz;
      const aheadOpen = isWalkable(nextIx, nextIz, false);

      const newX = p.x + p.dir.dx * step;
      const newZ = p.z + p.dir.dz * step;

      if (aheadOpen) {
        p.x = newX;
        p.z = newZ;
        // Keep aligned on perpendicular axis
        if (p.dir.dx !== 0) p.z += (center.z - p.z) * 0.35;
        if (p.dir.dz !== 0) p.x += (center.x - p.x) * 0.35;
        p.moving = true;
      } else {
        // Clamp at cell center if blocked by wall
        const pastCenter =
          (p.dir.dx > 0 && newX >= center.x) ||
          (p.dir.dx < 0 && newX <= center.x) ||
          (p.dir.dz > 0 && newZ >= center.z) ||
          (p.dir.dz < 0 && newZ <= center.z);

        if (pastCenter) {
          p.x = center.x;
          p.z = center.z;
          p.moving = false;
        } else {
          p.x = newX;
          p.z = newZ;
          p.moving = true;
        }
      }
    } else {
      p.moving = false;
    }

    if (Math.floor(p.z) === TUNNEL_IZ) {
      p.x = wrapHorizontalX(p.x);
    }

    if (p.moving) {
      p.mouthPhase += dt * 16;
      p.yaw = Math.atan2(p.dir.dx, p.dir.dz);
    }
  }

  _checkCollectibles() {
    const cell = worldToCell(this.pacMan.x, this.pacMan.z);
    const key = cellKey(cell.ix, cell.iz);
    const center = cellToWorld(cell.ix, cell.iz);
    const distSq = (this.pacMan.x - center.x) ** 2 + (this.pacMan.z - center.z) ** 2;
    if (distSq > 0.24) return;

    const pellet = this.pelletMap.get(key);
    if (pellet && !pellet.collected) {
      pellet.collected = true;
      this.collectedCount += 1;
      this._addScore(10);
      this.sound.playChomp();
    }

    const battery = this.world.batteries.get(key);
    if (battery && !battery.collected) {
      battery.collected = true;
      battery.node.visible = false;
      battery.light.intensity = 0;
      this.collectedCount += 1;
      this._addScore(50, center.x, center.z, 'POWER +50');
      this.sound.playBattery();

      this.frightenedTimer = Math.max(3.2, 6.2 - (this.level - 1) * 0.4);
      this.ghostCombo = 0;
      for (const g of this.ghostActors) {
        if (g.mode === 'ACTIVE') {
          g.mode = 'FRIGHTENED';
          g.dir = oppositeDir(g.dir);
          g.lastTurnCell = '-99,-99';
        }
      }
    }

    if (this.collectedCount >= this.totalCollectibles) {
      this.state = 'LEVEL_CLEAR';
      this.stateTimer = 2.0;
      this.sound.playLevelClear();
      this._spawnPopup(this.pacMan.x, this.pacMan.z, `SECTOR ${this.level} CLEAR!`);
    }
  }

  _getGhostTarget(g) {
    if (g.mode === 'EXITING') {
      return GHOST_EXIT_TARGET;
    }
    if (g.mode === 'EATEN') {
      return GHOST_HOME_CENTER;
    }
    if (g.mode === 'FRIGHTENED') {
      // Pseudo-random flee target away from Pac-Man
      const cell = worldToCell(g.x, g.z);
      const pCell = worldToCell(this.pacMan.x, this.pacMan.z);
      return {
        ix: cell.ix + (cell.ix - pCell.ix) * 2,
        iz: cell.iz + (cell.iz - pCell.iz) * 2,
      };
    }
    if (this.isScatter) {
      return g.scatterTarget;
    }

    const pCell = worldToCell(this.pacMan.x, this.pacMan.z);
    if (g.id === 'blinky') {
      return pCell;
    }
    if (g.id === 'pinky') {
      return {
        ix: pCell.ix + this.pacMan.dir.dx * 4,
        iz: pCell.iz + this.pacMan.dir.dz * 4,
      };
    }
    if (g.id === 'inky') {
      const blinky = this.ghostActors[0];
      const bCell = worldToCell(blinky.x, blinky.z);
      const aheadX = pCell.ix + this.pacMan.dir.dx * 2;
      const aheadZ = pCell.iz + this.pacMan.dir.dz * 2;
      return {
        ix: aheadX + (aheadX - bCell.ix),
        iz: aheadZ + (aheadZ - bCell.iz),
      };
    }
    // Clyde: chase when far, scatter when < 5 tiles
    const gCell = worldToCell(g.x, g.z);
    const dist = Math.hypot(gCell.ix - pCell.ix, gCell.iz - pCell.iz);
    return dist > 5 ? pCell : g.scatterTarget;
  }

  _moveGhosts(dt) {
    const baseGhostSpeed = Math.min(5.2, 3.45 + (this.level - 1) * 0.24);

    for (const g of this.ghostActors) {
      if (g.mode === 'IN_HOUSE') {
        g.releaseDelay -= dt;
        // Bob gently inside containment hub
        g.z = 0.5 + Math.sin(this.elapsed * 4 + g.x) * 0.14;
        if (g.releaseDelay <= 0) {
          g.mode = 'EXITING';
          g.lastTurnCell = '-99,-99';
        }
        continue;
      }

      let speed = baseGhostSpeed;
      if (g.mode === 'FRIGHTENED') speed = baseGhostSpeed * 0.62;
      else if (g.mode === 'EATEN') speed = baseGhostSpeed * 1.75;
      else if (g.mode === 'EXITING') speed = baseGhostSpeed * 0.85;

      const step = speed * dt;
      const allowHouse = g.mode === 'EXITING' || g.mode === 'EATEN';

      const cell = worldToCell(g.x, g.z);
      const center = cellToWorld(cell.ix, cell.iz);
      const key = cellKey(cell.ix, cell.iz);

      if (g.mode === 'EXITING' && cell.ix === GHOST_EXIT_TARGET.ix && cell.iz === GHOST_EXIT_TARGET.iz) {
        g.mode = this.frightenedTimer > 0 ? 'FRIGHTENED' : 'ACTIVE';
      } else if (g.mode === 'EATEN' && cell.ix === 0 && cell.iz === 0) {
        const dHome = Math.hypot(g.x - 0.5, g.z - 0.5);
        if (dHome < 0.22) {
          g.x = 0.5;
          g.z = 0.5;
          g.mode = 'EXITING';
          g.dir = DIRS.UP;
          g.lastTurnCell = '-99,-99';
          continue;
        }
      }

      const distToCenter = Math.hypot(g.x - center.x, g.z - center.z);
      if (g.lastTurnCell !== key && distToCenter <= Math.max(0.14, step * 1.15)) {
        g.x = center.x;
        g.z = center.z;
        g.lastTurnCell = key;

        const target = this._getGhostTarget(g);
        if (g.mode === 'FRIGHTENED') {
          const opts = getAvailableDirs(cell.ix, cell.iz, g.dir, allowHouse, false);
          g.dir = opts.length > 0 ? opts[Math.floor(Math.random() * opts.length)] : g.dir;
        } else {
          g.dir = chooseBestDirToward(cell.ix, cell.iz, target.ix, target.iz, g.dir, allowHouse, false);
        }
      }

      g.x += g.dir.dx * step;
      g.z += g.dir.dz * step;

      if (g.dir.dx !== 0) g.z += (center.z - g.z) * 0.35;
      if (g.dir.dz !== 0) g.x += (center.x - g.x) * 0.35;

      if (Math.floor(g.z) === TUNNEL_IZ) {
        g.x = wrapHorizontalX(g.x);
      }

      if (g.dir !== DIRS.NONE) {
        g.yaw = Math.atan2(g.dir.dx, g.dir.dz);
      }
    }
  }

  _checkCollisions() {
    for (const g of this.ghostActors) {
      if (g.mode === 'IN_HOUSE' || g.mode === 'EATEN') continue;
      const dist = Math.hypot(this.pacMan.x - g.x, this.pacMan.z - g.z);
      if (dist < 0.52) {
        if (g.mode === 'FRIGHTENED') {
          g.mode = 'EATEN';
          g.lastTurnCell = '-99,-99';
          this.ghostCombo += 1;
          const pts = 200 * Math.pow(2, Math.min(3, this.ghostCombo - 1));
          this._addScore(pts, g.x, g.z, `+${pts}`);
          this.sound.playEatGhost(this.ghostCombo);
        } else {
          this.state = 'DYING';
          this.stateTimer = 1.15;
          this.sound.playDeath();
          return;
        }
      }
    }
  }

  _syncVisuals(dt) {
    const pRig = this.world.pacManRig;
    if (pRig) {
      pRig.position.set(this.pacMan.x, 0.37, this.pacMan.z);
      pRig.rotation.y = this.pacMan.yaw;
      const mouthAngle = this.pacMan.moving
        ? 0.08 + 0.44 * (0.5 + 0.5 * Math.sin(this.pacMan.mouthPhase))
        : 0.14;
      this.world.pacManTopPivot.rotation.x = -mouthAngle;
      this.world.pacManBotPivot.rotation.x = mouthAngle;
    }

    for (const g of this.ghostActors) {
      const vg = this.world.ghosts[g.id];
      if (!vg) continue;
      const hover = Math.sin(this.elapsed * 4.5 + g.x) * 0.03;
      vg.rig.position.set(g.x, 0.51 + hover, g.z);
      vg.rig.rotation.y = g.yaw;
      this.world.setGhostVisual(g.id, g.mode, this.elapsed, this.frightenedTimer);
    }
  }

  _updateCamera(dt) {
    const mode = this.getCameraMode();
    if (mode === 'ORBIT') {
      this.controls.update();
      return;
    }

    if (mode === 'ARCADE') {
      this._camTargetPos.set(0.5, 25.5, 5.4);
      this._camLookTarget.set(0.5, 0.0, 1.1);
    } else {
      // TACTICAL 3/4 Follow Camera
      const leadX = this.pacMan.dir.dx * 0.7;
      const leadZ = this.pacMan.dir.dz * 0.7;
      this._camTargetPos.set(
        this.pacMan.x * 0.72 + leadX * 0.3,
        9.4,
        this.pacMan.z * 0.72 + 7.6 + leadZ * 0.3
      );
      this._camLookTarget.set(
        this.pacMan.x * 0.85 + leadX * 0.5,
        0.25,
        this.pacMan.z * 0.85 + leadZ * 0.5
      );
    }

    const lerpAmt = Math.min(1, dt * 5.2);
    this.world.camera.position.lerp(this._camTargetPos, lerpAmt);
    this.controls.target.lerp(this._camLookTarget, lerpAmt);
    this.world.camera.lookAt(this.controls.target);
  }

  dispose() {
    cancelAnimationFrame(this._rafId);
    this.controls.dispose();
  }
}
