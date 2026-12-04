/**
 * 音效引擎：全部用 Web Audio 实时合成（无需外部音频文件，加载 0 延迟）
 * 设计目标：木质棋子落在木盘 / 玉盘上的真实清脆感，而不是电子音。
 */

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
    opts: { slideTo?: number; delay?: number; reverb?: number } = {},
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

  play(name: SoundName) {
    if (!this.enabled) return;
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
        this.tone(72, 0.9, 'sawtooth', 0.16, { slideTo: 34, reverb: 0.5 });
        this.tone(144, 0.7, 'sine', 0.12, { slideTo: 70, reverb: 0.5 });
        this.tone(220, 0.55, 'triangle', 0.07, { reverb: 0.6 });
        this.tone(330, 0.5, 'sine', 0.05, { reverb: 0.6, delay: 0.06 });
        this.noise(0.7, 0.18, { type: 'bandpass', freq: 400, q: 0.6, toFreq: 2400 }, { reverb: 0.5 });
        break;
      }
      case 'phoenix': {
        const base = 523.25;
        [0, 4, 7, 12].forEach((semi, i) => {
          const f = base * Math.pow(2, semi / 12);
          this.tone(f, 0.7, 'sine', 0.12, { delay: i * 0.075, reverb: 0.65 });
          this.tone(f * 2, 0.5, 'triangle', 0.03, { delay: i * 0.075, reverb: 0.6 });
        });
        this.noise(0.5, 0.1, { type: 'highpass', freq: 3200 }, { reverb: 0.4 });
        this.tone(2093, 0.9, 'sine', 0.04, { delay: 0.3, reverb: 0.8 });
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
