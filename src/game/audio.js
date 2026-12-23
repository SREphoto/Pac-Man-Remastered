/**
 * Procedural Web Audio API synthesizer for Pac-Man Remastered.
 * Generates retro-industrial chomp, power battery surge, siren, door hydraulics,
 * ghost combo chimes, start jingle, level clear, and power-down audio.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.chompToggle = false;
    this.lastDoorSoundAt = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = muted;
  }

  _playTone({
    freq = 440,
    endFreq = null,
    duration = 0.08,
    type = 'triangle',
    gain = 0.12,
    delay = 0,
  }) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.015);
  }

  playChomp() {
    this.chompToggle = !this.chompToggle;
    if (this.chompToggle) {
      this._playTone({ freq: 330, endFreq: 490, duration: 0.065, type: 'triangle', gain: 0.09 });
    } else {
      this._playTone({ freq: 470, endFreq: 310, duration: 0.065, type: 'triangle', gain: 0.09 });
    }
  }

  playBattery() {
    this._playTone({ freq: 220, endFreq: 880, duration: 0.18, type: 'sawtooth', gain: 0.11 });
    this._playTone({ freq: 440, endFreq: 1180, duration: 0.22, type: 'sine', gain: 0.1, delay: 0.08 });
  }

  playEatGhost(combo = 1) {
    const base = 420 + combo * 140;
    this._playTone({ freq: base, endFreq: base * 1.9, duration: 0.14, type: 'square', gain: 0.11 });
    this._playTone({ freq: base * 1.5, endFreq: base * 2.4, duration: 0.18, type: 'triangle', gain: 0.1, delay: 0.08 });
  }

  playDoorOpen() {
    const now = performance.now();
    if (now - this.lastDoorSoundAt < 280) return;
    this.lastDoorSoundAt = now;
    this._playTone({ freq: 140, endFreq: 75, duration: 0.09, type: 'sine', gain: 0.05 });
  }

  playStartJingle() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this._playTone({
        freq: n,
        duration: i === notes.length - 1 ? 0.22 : 0.09,
        type: 'triangle',
        gain: 0.11,
        delay: i * 0.085,
      });
    });
  }

  playDeath() {
    const steps = 8;
    for (let i = 0; i < steps; i++) {
      const f = 540 - i * 52;
      this._playTone({
        freq: f,
        endFreq: f - 35,
        duration: 0.09,
        type: 'sawtooth',
        gain: 0.1,
        delay: i * 0.085,
      });
    }
  }

  playLevelClear() {
    const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    notes.forEach((n, i) => {
      this._playTone({
        freq: n,
        duration: 0.13,
        type: 'triangle',
        gain: 0.12,
        delay: i * 0.09,
      });
    });
  }
}
