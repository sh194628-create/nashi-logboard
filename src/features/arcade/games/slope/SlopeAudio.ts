// src/features/arcade/games/slope/SlopeAudio.ts
// Web Audio API による完全プロシージャル効果音シンセ（外部音源ファイル不使用・ミュート保持・完全解放対応）

const MUTE_STORAGE_KEY = 'nashi_arcade_mute_v1';

export class SlopeAudio {
  private ctx: AudioContext | null = null;
  private muted: boolean;

  constructor() {
    this.muted = this.readSavedMute();
  }

  private readSavedMute(): boolean {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    return this.muted;
  }

  unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // オーディオ非対応環境では無音で続行
    }
  }

  private playTone(params: {
    type: OscillatorType;
    startFreq: number;
    endFreq: number;
    durationSec: number;
    gainPeak: number;
    delaySec?: number;
  }): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const startAt = ctx.currentTime + (params.delaySec ?? 0);
    const endAt = startAt + params.durationSec;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = params.type;
    osc.frequency.setValueAtTime(params.startFreq, startAt);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, params.endFreq), endAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(params.gainPeak, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startAt);
    osc.stop(endAt + 0.02);
  }

  playStart(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: 'triangle',
        startFreq: freq,
        endFreq: freq * 1.03,
        durationSec: 0.09,
        gainPeak: 0.08,
        delaySec: idx * 0.055,
      });
    });
  }

  playJump(): void {
    this.playTone({
      type: 'sine',
      startFreq: 240,
      endFreq: 620,
      durationSec: 0.16,
      gainPeak: 0.09,
    });
  }

  playBoost(): void {
    this.playTone({
      type: 'sawtooth',
      startFreq: 320,
      endFreq: 920,
      durationSec: 0.2,
      gainPeak: 0.065,
    });
  }

  playShieldPickup(): void {
    const notes = [659.25, 880, 1174.66];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: 'sine',
        startFreq: freq,
        endFreq: freq * 1.06,
        durationSec: 0.14,
        gainPeak: 0.085,
        delaySec: idx * 0.045,
      });
    });
  }

  playShieldBreak(): void {
    this.playTone({
      type: 'triangle',
      startFreq: 720,
      endFreq: 190,
      durationSec: 0.22,
      gainPeak: 0.11,
    });
    this.playTone({
      type: 'sine',
      startFreq: 1046.5,
      endFreq: 523.25,
      durationSec: 0.16,
      gainPeak: 0.075,
      delaySec: 0.03,
    });
  }

  playIceSlow(): void {
    this.playTone({
      type: 'sine',
      startFreq: 980,
      endFreq: 420,
      durationSec: 0.28,
      gainPeak: 0.08,
    });
    this.playTone({
      type: 'triangle',
      startFreq: 1320,
      endFreq: 660,
      durationSec: 0.22,
      gainPeak: 0.055,
      delaySec: 0.05,
    });
  }

  playMilestone(): void {
    this.playTone({
      type: 'triangle',
      startFreq: 880,
      endFreq: 880,
      durationSec: 0.08,
      gainPeak: 0.075,
    });
    this.playTone({
      type: 'triangle',
      startFreq: 1318.5,
      endFreq: 1318.5,
      durationSec: 0.14,
      gainPeak: 0.085,
      delaySec: 0.07,
    });
  }

  playCrash(): void {
    this.playTone({
      type: 'sawtooth',
      startFreq: 175,
      endFreq: 38,
      durationSec: 0.34,
      gainPeak: 0.12,
    });
    this.playTone({
      type: 'square',
      startFreq: 110,
      endFreq: 28,
      durationSec: 0.28,
      gainPeak: 0.07,
      delaySec: 0.02,
    });
  }

  playLevelUp(): void {
    const fanfare = [587.33, 739.99, 880, 1174.66];
    fanfare.forEach((freq, idx) => {
      this.playTone({
        type: 'triangle',
        startFreq: freq,
        endFreq: freq,
        durationSec: idx === 3 ? 0.28 : 0.1,
        gainPeak: 0.095,
        delaySec: idx * 0.08,
      });
    });
  }

  dispose(): void {
    if (this.ctx) {
      const target = this.ctx;
      this.ctx = null;
      void target.close().catch(() => {});
    }
  }
}
