/**
 * 音效引擎：全部用 Web Audio 实时合成（无需外部音频文件，加载 0 延迟）
 * 设计目标：木质棋子落在木盘 / 玉盘上的真实清脆感，而不是电子音。
 */

import dragonRoarUrl from '../assets/audio/dragon-roar.mp3';
import phoenixCryUrl from '../assets/audio/phoenix-cry.mp3';

const SAMPLES: Partial<Record<SoundName, string>> = {
  dragon: dragonRoarUrl,
  phoenix: phoenixCryUrl,
};

export type SoundName =
  | 'place'
  | 'placeOpp'
  | 'move'
  | 'capture'
  | 'dragon'
  | 'phoenix'
  | 'select'
  | 'error'
  | 'win'
  | 'lose'
  | 'click'
  | 'join';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  volume = 0.7;
  enabled = true;

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 24;
    comp.ratio.value = 3;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    master.connect(comp).connect(ctx.destination);
    this.master = master;

    const len = Math.floor(ctx.sampleRate * 1.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const rvGain = ctx.createGain();
    rvGain.gain.value = 0.22;
    conv.connect(rvGain).connect(master);
    this.reverb = conv;

    const nLen = Math.floor(ctx.sampleRate * 1.2);
    const nb = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
    }
  }

  private now() {
    return this.ctx!.currentTime;
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    opts: { slideTo?: number; delay?: number; reverb?: number; vib?: { rate: number; depth: number } } = {},
  ) {
    const ctx = this.ctx!;
    const t = this.now() + (opts.delay || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (opts.vib) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.value = opts.vib.rate;
      lg.gain.value = opts.vib.depth;
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
    }
    osc.connect(g);
    g.connect(this.master!);
    if (opts.reverb && this.reverb) {
      const rg = ctx.createGain();
      rg.gain.value = opts.reverb;
      g.connect(rg).connect(this.reverb);
    }
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(
    dur: number,
    gain: number,
    filter: { type: BiquadFilterType; freq: number; q?: number; toFreq?: number },
    opts: { delay?: number; reverb?: number } = {},
  ) {
    const ctx = this.ctx!;
    const t = this.now() + (opts.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf!;
    src.loop = true;
    const bf = ctx.createBiquadFilter();
    bf.type = filter.type;
    bf.frequency.setValueAtTime(filter.freq, t);
    bf.Q.value = filter.q ?? 1;
    if (filter.toFreq) bf.frequency.exponentialRampToValueAtTime(Math.max(40, filter.toFreq), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bf).connect(g);
    g.connect(this.master!);
    if (opts.reverb && this.reverb) {
      const rg = ctx.createGain();
      rg.gain.value = opts.reverb;
      g.connect(rg).connect(this.reverb);
    }
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  private samples: Partial<Record<SoundName, HTMLAudioElement>> = {};

  /** 真实音效（龙吟/凤鸣）优先，失败再回退合成 */
  private playSample(name: SoundName): boolean {
    const url = SAMPLES[name];
    if (!url) return false;
    try {
      let el = this.samples[name];
      if (!el) {
        el = new Audio(url);
        el.preload = 'auto';
        this.samples[name] = el;
      }
      el.volume = Math.min(1, this.volume);
      el.currentTime = 0;
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  }

  /** 进入对局前后预载音频 */
  preload() {
    for (const url of Object.values(SAMPLES)) {
      if (!url) continue;
      try {
        const a = new Audio(url);
        a.preload = 'auto';
      } catch {
        /* ignore */
      }
    }
  }

  play(name: SoundName) {
    if (!this.enabled) return;
    if (this.playSample(name)) return;
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const detune = 1 + (Math.random() - 0.5) * 0.12;

    switch (name) {
      case 'place': {
        this.noise(0.055, 0.5, { type: 'bandpass', freq: 1750 * detune, q: 1.6 });
        this.tone(320 * detune, 0.11, 'sine', 0.34, { slideTo: 190, reverb: 0.25 });
        this.tone(760 * detune, 0.05, 'triangle', 0.12, { reverb: 0.15 });
        break;
      }
      case 'placeOpp': {
        this.noise(0.06, 0.4, { type: 'bandpass', freq: 1050 * detune, q: 1.2 });
        this.tone(210 * detune, 0.14, 'sine', 0.3, { slideTo: 120, reverb: 0.3 });
        break;
      }
      case 'move': {
        this.noise(0.16, 0.22, { type: 'lowpass', freq: 2600, toFreq: 500 });
        this.tone(240, 0.1, 'sine', 0.14, { slideTo: 180 });
        break;
      }
      case 'capture': {
        this.tone(96, 0.28, 'sine', 0.5, { slideTo: 44, reverb: 0.35 });
        this.noise(0.2, 0.35, { type: 'bandpass', freq: 620, q: 0.7, toFreq: 180 }, { reverb: 0.3 });
        this.tone(430, 0.09, 'square', 0.06, { delay: 0.02 });
        break;
      }
      case 'dragon': {
        // 龙吟：极低频胸腔共振 + 喉部嘶鸣 + 长混响，先扬后挫
        this.tone(46, 1.7, 'sine', 0.34, { reverb: 0.55, vib: { rate: 5.3, depth: 3.2 } });
        this.tone(66, 1.5, 'sawtooth', 0.11, { slideTo: 50, reverb: 0.6, vib: { rate: 6.1, depth: 5 } });
        this.tone(98, 1.3, 'sawtooth', 0.06, { slideTo: 74, reverb: 0.55, delay: 0.06 });
        this.tone(196, 1.1, 'triangle', 0.05, { slideTo: 132, reverb: 0.6, delay: 0.08 });
        this.noise(1.2, 0.15, { type: 'bandpass', freq: 540, q: 0.9, toFreq: 300 }, { reverb: 0.55 });
        this.noise(0.85, 0.07, { type: 'bandpass', freq: 1900, q: 1.5, toFreq: 850 }, { reverb: 0.5, delay: 0.06 });
        this.noise(1.6, 0.05, { type: 'lowpass', freq: 320 }, { reverb: 0.6 });
        break;
      }
      case 'phoenix': {
        // 凤鸣：清亮上扬的连鸣 + 铃音泛音，尾音悠长
        this.tone(784, 0.42, 'sine', 0.15, { slideTo: 1175, reverb: 0.6 });
        this.tone(1047, 0.5, 'triangle', 0.07, { slideTo: 1568, delay: 0.16, reverb: 0.65 });
        this.tone(1319, 0.62, 'sine', 0.13, { slideTo: 1976, delay: 0.3, reverb: 0.72 });
        this.tone(1976, 0.7, 'triangle', 0.05, { delay: 0.48, reverb: 0.7, vib: { rate: 7, depth: 12 } });
        [2637, 3136, 3951].forEach((f, i) =>
          this.tone(f, 1.15, 'sine', 0.032, { delay: 0.4 + i * 0.09, reverb: 0.85, vib: { rate: 6, depth: 6 } }),
        );
        this.noise(0.55, 0.07, { type: 'highpass', freq: 4600 }, { reverb: 0.5 });
        break;
      }
      case 'select': {
        this.tone(1180, 0.045, 'sine', 0.1);
        break;
      }
      case 'error': {
        this.tone(180, 0.1, 'square', 0.09, { slideTo: 130 });
        this.tone(130, 0.12, 'square', 0.07, { delay: 0.07, slideTo: 96 });
        break;
      }
      case 'win': {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          this.tone(f, 1.4, 'sine', 0.12, { delay: i * 0.14, reverb: 0.7 });
          this.tone(f * 2, 0.9, 'triangle', 0.03, { delay: i * 0.14, reverb: 0.6 });
        });
        break;
      }
      case 'lose': {
        [392, 349.23, 293.66, 220].forEach((f, i) => {
          this.tone(f, 0.9, 'sine', 0.09, { delay: i * 0.16, reverb: 0.6 });
        });
        break;
      }
      case 'click': {
        this.tone(880, 0.03, 'sine', 0.055);
        break;
      }
      case 'join': {
        this.tone(660, 0.18, 'sine', 0.1, { reverb: 0.4 });
        this.tone(990, 0.22, 'sine', 0.06, { delay: 0.08, reverb: 0.4 });
        break;
      }
    }
  }
}

export const sound = new SoundEngine();
