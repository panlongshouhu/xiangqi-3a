// 纯 WebAudio 合成的战场音效，无外部音频资源

export class SoundFX {
  constructor({ muted = false } = {}) {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.ambientGain = null;
    this.musicGain = null;
    this.musicBus = null;
    this._musicTimer = null;
    this._musicStartTimer = null;
    this._musicStep = 0;
    this._ambientActive = false;
    this.muted = muted;
    this.volume = 0.58;
  }

  async unlock() {
    try {
      if (!this.ctx) this._create();
      if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
    } catch (error) {
      console.warn('[SoundFX] 无法启动音频', error);
    }
  }

  _create() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(ctx.destination);

    // 白噪声缓冲
    const noiseLength = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    // 低频风声环境音
    const windLength = ctx.sampleRate * 5;
    const windBuffer = ctx.createBuffer(1, windLength, ctx.sampleRate);
    const windData = windBuffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < windLength; i += 1) {
      const white = Math.random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      windData[i] = brown * 3.2;
    }
    const windSource = ctx.createBufferSource();
    windSource.buffer = windBuffer;
    windSource.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSource.connect(windFilter).connect(windGain).connect(this.master);
    windSource.start();
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 130;
    lfo.connect(lfoGain).connect(windFilter.frequency);
    lfo.start();
    this.ambientGain = windGain;

    // 背景音乐总线：古琴拨弦 + 低音铺底 + 轻微混响，全部实时合成
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.connect(this.musicGain);
    const reverb = ctx.createConvolver();
    reverb.buffer = this._createImpulse(1.8, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.24;
    this.musicBus.connect(reverb).connect(wet).connect(this.musicGain);

    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 240;
    padFilter.Q.value = 0.5;
    const padGain = ctx.createGain();
    padGain.gain.value = 0.055;
    padFilter.connect(padGain).connect(this.musicGain);
    const padA = ctx.createOscillator();
    padA.type = 'sine';
    padA.frequency.value = 55;
    const padB = ctx.createOscillator();
    padB.type = 'triangle';
    padB.frequency.value = 82.5;
    const padBGain = ctx.createGain();
    padBGain.gain.value = 0.35;
    padA.connect(padFilter);
    padB.connect(padBGain).connect(padFilter);
    padA.start();
    padB.start();
    const padLfo = ctx.createOscillator();
    padLfo.frequency.value = 0.045;
    const padLfoGain = ctx.createGain();
    padLfoGain.gain.value = 0.018;
    padLfo.connect(padLfoGain).connect(padGain.gain);
    padLfo.start();
  }

  setAmbient(active) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this._ambientActive = active;
    if (this.ambientGain) {
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setTargetAtTime(active ? 0.14 : 0, now, 0.8);
    }
    if (this.musicGain) {
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(active ? 0.2 : 0, now, 0.9);
    }
    if (active) this._startMusic();
    else this._stopMusic();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, now, 0.04);
    }
  }

  _createImpulse(duration, decay) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  }

  _startMusic() {
    if (this._musicTimer || !this.ctx) return;
    this._musicStep = 0;
    this._musicTimer = window.setInterval(() => {
      if (!this._ambientActive || this.muted) return;
      this._musicStep += 1;
      this._playMusicPhrase();
    }, 2400);
    this._musicStartTimer = window.setTimeout(() => {
      this._musicStartTimer = null;
      if (this._ambientActive && !this.muted) this._playMusicPhrase();
    }, 700);
  }

  _stopMusic() {
    if (this._musicTimer) {
      window.clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
    if (this._musicStartTimer) {
      window.clearTimeout(this._musicStartTimer);
      this._musicStartTimer = null;
    }
  }

  _playMusicPhrase() {
    if (!this.ctx || this.muted || !this.musicBus) return;
    // 宫商角徵羽五声音阶，低音古琴拨弦
    const scale = [146.83, 164.81, 196, 220, 261.63, 293.66, 329.63, 392, 440];
    const phrase = [3, 5, 7, 5, 8, 6, 4, 7, 3, 5, 8, 6];
    const note = scale[phrase[this._musicStep % phrase.length] % scale.length];
    this._pluck(note, 0.045, 2.3);
    if (this._musicStep % 3 === 1) {
      this._pluck(note * 1.5, 0.026, 1.7, 0.42);
    }
    if (this._musicStep % 8 === 0) {
      this._drum(0.05);
    }
  }

  _pluck(freq, volume = 0.05, duration = 2.2, delay = 0) {
    this._tone({
      freq, endFreq: freq * 0.992, type: 'triangle', duration, volume, delay, attack: 0.012,
      destination: this.musicBus,
    });
    this._tone({
      freq: freq * 2, endFreq: freq * 1.98, type: 'sine', duration: duration * 0.55,
      volume: volume * 0.28, delay: delay + 0.006, attack: 0.008, destination: this.musicBus,
    });
    this._noise({
      duration: 0.05, volume: volume * 0.35, type: 'bandpass', freq: 2400, q: 0.9,
      delay, attack: 0.002, destination: this.musicBus,
    });
  }

  _drum(volume = 0.06, delay = 0) {
    this._tone({
      freq: 58, endFreq: 32, type: 'sine', duration: 0.85, volume, delay, attack: 0.01,
      destination: this.musicBus,
    });
    this._noise({
      duration: 0.25, volume: volume * 0.35, type: 'lowpass', freq: 320, endFreq: 90, q: 0.6,
      delay, destination: this.musicBus,
    });
  }

  _tone({ freq, endFreq = null, type = 'sine', duration = 0.2, volume = 0.1, delay = 0, attack = 0.006, destination = this.master }) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(destination);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  _noise({ duration = 0.1, volume = 0.1, type = 'bandpass', freq = 1000, endFreq = null, q = 1, delay = 0, attack = 0.003, destination = this.master }) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, start);
    if (endFreq != null) filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(gain).connect(destination);
    source.start(start, Math.random() * 1.2);
    source.stop(start + duration + 0.05);
  }

  _playSelectSound(piece) {
    switch (piece) {
      case 'pawn':
        this._tone({ freq: 520, endFreq: 420, type: 'triangle', duration: 0.06, volume: 0.028 });
        break;
      case 'horse':
        this._tone({ freq: 430, endFreq: 360, type: 'triangle', duration: 0.07, volume: 0.03 });
        this._tone({ freq: 360, endFreq: 320, type: 'sine', duration: 0.08, volume: 0.02, delay: 0.05 });
        break;
      case 'rook':
        this._tone({ freq: 300, endFreq: 220, type: 'triangle', duration: 0.08, volume: 0.035 });
        this._noise({ duration: 0.04, volume: 0.018, freq: 700, q: 0.8 });
        break;
      case 'cannon':
        this._tone({ freq: 360, endFreq: 280, type: 'triangle', duration: 0.075, volume: 0.03 });
        break;
      case 'advisor':
        this._tone({ freq: 640, endFreq: 520, type: 'sine', duration: 0.07, volume: 0.024 });
        break;
      case 'elephant':
        this._tone({ freq: 240, endFreq: 180, type: 'sine', duration: 0.08, volume: 0.034 });
        break;
      case 'king':
        this._tone({ freq: 260, endFreq: 200, type: 'triangle', duration: 0.1, volume: 0.034 });
        break;
      default:
        this._tone({ freq: 690, endFreq: 420, type: 'triangle', duration: 0.085, volume: 0.035 });
        break;
    }
  }

  _playMoveSound(piece) {
    switch (piece) {
      case 'pawn':
        this._tone({ freq: 230, endFreq: 160, type: 'triangle', duration: 0.1, volume: 0.07 });
        this._noise({ duration: 0.06, volume: 0.06, freq: 700, q: 0.8 });
        break;
      case 'horse':
        this._tone({ freq: 150, endFreq: 90, type: 'sine', duration: 0.09, volume: 0.12 });
        this._noise({ duration: 0.05, volume: 0.06, freq: 500, q: 0.8 });
        this._tone({ freq: 140, endFreq: 85, type: 'sine', duration: 0.1, volume: 0.1, delay: 0.09 });
        this._noise({ duration: 0.05, volume: 0.05, freq: 450, q: 0.8, delay: 0.09 });
        break;
      case 'rook':
        this._tone({ freq: 96, endFreq: 58, type: 'sine', duration: 0.22, volume: 0.16 });
        this._noise({ duration: 0.14, volume: 0.09, type: 'lowpass', freq: 700, endFreq: 280, q: 0.7 });
        this._tone({ freq: 420, endFreq: 300, type: 'triangle', duration: 0.12, volume: 0.04, delay: 0.02 });
        break;
      case 'cannon':
        this._tone({ freq: 130, endFreq: 74, type: 'sine', duration: 0.2, volume: 0.13 });
        this._noise({ duration: 0.16, volume: 0.07, type: 'lowpass', freq: 500, endFreq: 180, q: 0.6 });
        break;
      case 'advisor':
        this._tone({ freq: 330, endFreq: 240, type: 'triangle', duration: 0.1, volume: 0.05 });
        this._noise({ duration: 0.05, volume: 0.03, freq: 1800, q: 1.2 });
        break;
      case 'elephant':
        this._tone({ freq: 108, endFreq: 64, type: 'sine', duration: 0.3, volume: 0.15 });
        this._noise({ duration: 0.2, volume: 0.08, type: 'lowpass', freq: 380, endFreq: 160, q: 0.7 });
        break;
      case 'king':
        this._tone({ freq: 88, endFreq: 52, type: 'sine', duration: 0.4, volume: 0.15 });
        this._tone({ freq: 176, endFreq: 110, type: 'triangle', duration: 0.32, volume: 0.045 });
        this._noise({ duration: 0.12, volume: 0.04, freq: 600, q: 0.8 });
        break;
      default:
        this._tone({ freq: 168, endFreq: 66, type: 'sine', duration: 0.17, volume: 0.18 });
        this._noise({ duration: 0.085, volume: 0.1, freq: 420, q: 0.8 });
        break;
    }
  }

  _playCaptureSound(attacker, victim) {
    // 基础撞击
    this._tone({ freq: 112, endFreq: 38, type: 'sine', duration: 0.5, volume: 0.2 });
    this._noise({ duration: 0.3, volume: 0.11, type: 'lowpass', freq: 1200, endFreq: 220, q: 0.6 });

    // 进攻方角色音
    switch (attacker) {
      case 'rook':
        this._tone({ freq: 620, endFreq: 260, type: 'triangle', duration: 0.18, volume: 0.08 });
        this._noise({ duration: 0.18, volume: 0.08, type: 'bandpass', freq: 2400, q: 1.2, delay: 0.01 });
        break;
      case 'horse':
        this._tone({ freq: 180, endFreq: 100, type: 'sine', duration: 0.12, volume: 0.12 });
        this._noise({ duration: 0.08, volume: 0.09, freq: 900, q: 0.8, delay: 0.02 });
        break;
      case 'cannon':
        this._tone({ freq: 72, endFreq: 28, type: 'sine', duration: 0.8, volume: 0.3 });
        this._noise({ duration: 0.55, volume: 0.17, type: 'lowpass', freq: 1500, endFreq: 180, q: 0.6 });
        break;
      case 'pawn':
        this._noise({ duration: 0.08, volume: 0.1, type: 'highpass', freq: 1800, q: 0.8 });
        break;
      case 'advisor':
        this._noise({ duration: 0.14, volume: 0.08, type: 'bandpass', freq: 1800, endFreq: 600, q: 1.0 });
        break;
      case 'elephant':
        this._tone({ freq: 82, endFreq: 36, type: 'sine', duration: 0.5, volume: 0.22 });
        this._noise({ duration: 0.3, volume: 0.12, type: 'lowpass', freq: 500, endFreq: 150, q: 0.6 });
        break;
      case 'king':
        this._tone({ freq: 70, endFreq: 30, type: 'sine', duration: 0.8, volume: 0.24 });
        this._tone({ freq: 196, endFreq: 146, type: 'triangle', duration: 0.6, volume: 0.06 });
        break;
      default:
        break;
    }

    // 被吃方角色碎裂音
    switch (victim) {
      case 'pawn':
        this._noise({ duration: 0.12, volume: 0.08, type: 'bandpass', freq: 1400, q: 1.2, delay: 0.03 });
        break;
      case 'horse':
        this._noise({ duration: 0.16, volume: 0.08, type: 'bandpass', freq: 900, q: 1.0, delay: 0.03 });
        this._tone({ freq: 260, endFreq: 120, type: 'triangle', duration: 0.16, volume: 0.05, delay: 0.04 });
        break;
      case 'rook':
        this._noise({ duration: 0.2, volume: 0.1, type: 'bandpass', freq: 2200, q: 1.0, delay: 0.03 });
        this._tone({ freq: 520, endFreq: 180, type: 'triangle', duration: 0.22, volume: 0.06, delay: 0.03 });
        break;
      case 'cannon':
        this._tone({ freq: 60, endFreq: 24, type: 'sine', duration: 0.6, volume: 0.2, delay: 0.02 });
        this._noise({ duration: 0.4, volume: 0.12, type: 'lowpass', freq: 1000, endFreq: 160, q: 0.6, delay: 0.02 });
        break;
      case 'advisor':
        this._noise({ duration: 0.18, volume: 0.08, type: 'bandpass', freq: 1600, q: 1.1, delay: 0.03 });
        break;
      case 'elephant':
        this._noise({ duration: 0.22, volume: 0.1, type: 'lowpass', freq: 700, endFreq: 200, q: 0.7, delay: 0.03 });
        break;
      case 'king':
        this._tone({ freq: 65, endFreq: 22, type: 'sine', duration: 1.0, volume: 0.22, delay: 0.02 });
        this._tone({ freq: 147, endFreq: 98, type: 'triangle', duration: 0.9, volume: 0.06, delay: 0.03 });
        break;
      default:
        break;
    }
  }

  play(name, options = {}) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'select':
        this._playSelectSound(options.piece);
        break;
      case 'move':
        this._playMoveSound(options.piece);
        break;
      case 'capture':
        this._playCaptureSound(options.piece, options.victim);
        break;
      case 'cannon':
        this._noise({ duration: 0.42, volume: 0.21, type: 'lowpass', freq: 1700, endFreq: 220, q: 0.6 });
        this._tone({ freq: 96, endFreq: 34, type: 'sine', duration: 0.62, volume: 0.38 });
        this._tone({ freq: 230, endFreq: 74, type: 'triangle', duration: 0.3, volume: 0.13, delay: 0.02 });
        this._noise({ duration: 0.2, volume: 0.1, type: 'highpass', freq: 2100, q: 0.6, delay: 0.02 });
        break;
      case 'check':
        this._tone({ freq: 196, endFreq: 170, type: 'triangle', duration: 0.9, volume: 0.16 });
        this._tone({ freq: 392, endFreq: 349, type: 'sine', duration: 0.8, volume: 0.1 });
        this._tone({ freq: 587, endFreq: 554, type: 'sine', duration: 0.6, volume: 0.055 });
        this._tone({ freq: 196, endFreq: 140, type: 'triangle', duration: 0.8, volume: 0.11, delay: 0.24 });
        this._noise({ duration: 0.22, volume: 0.06, freq: 2600, q: 0.8, delay: 0.01 });
        break;
      case 'win': {
        this._tone({ freq: 130, endFreq: 60, type: 'sine', duration: 1.4, volume: 0.24 });
        this._noise({ duration: 0.5, volume: 0.09, freq: 900, q: 0.6 });
        const notes = [392, 523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
          this._tone({ freq, type: 'triangle', duration: 0.85, volume: 0.095 - i * 0.008, delay: 0.1 + i * 0.16 });
          this._tone({ freq: freq * 2, type: 'sine', duration: 0.6, volume: 0.025, delay: 0.1 + i * 0.16 });
        });
        this._noise({ duration: 0.75, volume: 0.055, freq: 5200, q: 0.8, delay: 0.55 });
        break;
      }
      case 'lose': {
        this._tone({ freq: 110, endFreq: 48, type: 'sine', duration: 1.3, volume: 0.23 });
        const notes = [329.63, 277.18, 220, 164.81];
        notes.forEach((freq, i) => {
          this._tone({ freq, endFreq: freq * 0.94, type: 'triangle', duration: 0.9, volume: 0.09, delay: i * 0.19 });
        });
        this._noise({ duration: 0.8, volume: 0.04, freq: 300, q: 0.5, type: 'lowpass' });
        break;
      }
      case 'start':
        this._tone({ freq: 124, endFreq: 42, type: 'sine', duration: 0.85, volume: 0.28 });
        this._noise({ duration: 0.55, volume: 0.12, type: 'lowpass', freq: 1300, endFreq: 260, q: 0.5 });
        this._tone({ freq: 246.94, type: 'triangle', duration: 1.2, volume: 0.08, delay: 0.06 });
        this._tone({ freq: 369.99, type: 'sine', duration: 1.0, volume: 0.045, delay: 0.12 });
        break;
      case 'horn':
        // 低沉悠长的战场号角
        this._tone({ freq: 98, endFreq: 92, type: 'triangle', duration: 2.2, volume: 0.09, attack: 0.28 });
        this._tone({ freq: 147, endFreq: 138, type: 'triangle', duration: 1.9, volume: 0.055, attack: 0.3, delay: 0.08 });
        this._tone({ freq: 196, endFreq: 185, type: 'sine', duration: 1.5, volume: 0.028, attack: 0.34, delay: 0.12 });
        this._noise({ duration: 1.2, volume: 0.035, freq: 380, q: 1.2, attack: 0.3 });
        break;
      case 'undo':
        this._tone({ freq: 420, endFreq: 600, type: 'triangle', duration: 0.12, volume: 0.04 });
        this._tone({ freq: 320, endFreq: 460, type: 'triangle', duration: 0.14, volume: 0.032, delay: 0.09 });
        break;
      case 'ui':
        this._tone({ freq: 760, endFreq: 660, type: 'triangle', duration: 0.055, volume: 0.022 });
        break;
      case 'error':
        this._tone({ freq: 180, endFreq: 120, type: 'square', duration: 0.16, volume: 0.035 });
        break;
      default:
        break;
    }
  }
}
