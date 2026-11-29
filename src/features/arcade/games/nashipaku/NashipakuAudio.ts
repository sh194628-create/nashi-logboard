// src/features/arcade/games/nashipaku/NashipakuAudio.ts
// 『ナシパク』用 Web Audio API シンセ効果音（外部音源不使用・完全解放対応）

const MUTE_KEY = 'nashi_arcade_mute_v1';

export class NashipakuAudio {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private wakaToggle = false;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    return this.muted;
  }

  unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctx) this.ctx = new Ctx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } catch {
      // ignore
    }
  }

  private tone(
    type: OscillatorType,
    fStart: number,
    fEnd: number,
    dur: number,
    peak: number,
    delay = 0,
  ): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;

    const t0 = ctx.currentTime + delay;
    const t1 = t0 + dur;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, fEnd), t1);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t1 + 0.015);
  }

  playChomp(): void {
    this.wakaToggle = !this.wakaToggle;
    if (this.wakaToggle) {
      this.tone('triangle', 310, 460, 0.055, 0.055);
    } else {
      this.tone('triangle', 440, 290, 0.055, 0.055);
    }
  }

  playPowerPear(): void {
    [440, 587.3, 784, 1046.5].forEach((f, i) => {
      this.tone('sine', f, f * 1.06, 0.08, 0.08, i * 0.045);
    });
  }

  playEatEnemy(): void {
    this.tone('sawtooth', 260, 980, 0.18, 0.085);
  }

  playBonusPear(): void {
    this.tone('triangle', 659.25, 987.77, 0.1, 0.08);
    this.tone('triangle', 987.77, 1318.5, 0.14, 0.09, 0.08);
  }

  playStageClear(): void {
    const melody = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    melody.forEach((f, i) => {
      this.tone('triangle', f, f, i === 4 ? 0.25 : 0.09, 0.09, i * 0.075);
    });
  }

  playMiss(): void {
    this.tone('sawtooth', 420, 75, 0.38, 0.1);
  }

  playLevelUp(): void {
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      this.tone('triangle', f, f, i === 3 ? 0.28 : 0.1, 0.095, i * 0.08);
    });
  }

  dispose(): void {
    if (this.ctx) {
      const c = this.ctx;
      this.ctx = null;
      void c.close().catch(() => {});
    }
  }
}
