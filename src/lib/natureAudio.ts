import type { AudioMixerSettings, LivingEnvironmentId, WallpaperId } from '../types/study';
import { isLivingEnvironment } from './wallpapers';

/**
 * Lightweight, 100% offline procedural Web Audio nature soundscape engine
 * with independent Forest, Rain, Wind, and Distant Thunder mixer channels.
 * Never autoplays: must be explicitly started by a user gesture.
 */
class NatureAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private forestGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private activeEnv: LivingEnvironmentId | null = null;
  private stopFns: Array<() => void> = [];
  private timers: number[] = [];
  private isRunning = false;
  private targetVolume = 0.35;
  private isMuted = false;
  private mixer: AudioMixerSettings = { forest: 0.55, rain: 0.75, wind: 0.45, thunder: 0.5 };

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown' | 'white', seconds = 4): AudioBuffer {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'white') {
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    } else if (type === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.04;
        b6 = white * 0.115926;
      }
    } else {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 2.2;
      }
    }
    return buffer;
  }

  private addLoopingNoise(
    ctx: AudioContext,
    dest: AudioNode,
    type: 'pink' | 'brown' | 'white',
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    gainValue: number,
    lfoRate?: number,
    lfoDepth?: number
  ) {
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, type, 4);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.value = gainValue;

    let lfo: OscillatorNode | null = null;
    if (lfoRate && lfoDepth) {
      lfo = ctx.createOscillator();
      lfo.frequency.value = lfoRate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = lfoDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start();

    this.stopFns.push(() => {
      try { src.stop(); } catch { /* noop */ }
      try { src.disconnect(); } catch { /* noop */ }
      if (lfo) {
        try { lfo.stop(); } catch { /* noop */ }
        try { lfo.disconnect(); } catch { /* noop */ }
      }
    });
  }

  private scheduleBirds(ctx: AudioContext, dest: AudioNode, quietFactor = 1) {
    const chirp = () => {
      if (!this.isRunning || !this.ctx || !this.masterGain) return;
      const now = ctx.currentTime;
      const notes = Math.random() > 0.45 ? 2 : 1;
      for (let i = 0; i < notes; i++) {
        const start = now + i * 0.16;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const baseFreq = 2100 + Math.random() * 1400;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, start);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * (1.18 + Math.random() * 0.18), start + 0.055);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.96, start + 0.12);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.028 * quietFactor, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.13);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(start);
        osc.stop(start + 0.14);
      }
      this.timers.push(window.setTimeout(chirp, 4200 + Math.random() * 6800));
    };
    this.timers.push(window.setTimeout(chirp, 1600 + Math.random() * 2400));
  }

  private scheduleCrickets(ctx: AudioContext, dest: AudioNode) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 3950;
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0;
    const masterCricket = ctx.createGain();
    masterCricket.gain.value = 0.016;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3950;
    filter.Q.value = 8;

    osc.connect(pulseGain);
    pulseGain.connect(filter);
    filter.connect(masterCricket);
    masterCricket.connect(dest);
    osc.start();

    this.stopFns.push(() => {
      try { osc.stop(); } catch { /* noop */ }
      try { osc.disconnect(); } catch { /* noop */ }
    });

    const pulse = () => {
      if (!this.isRunning) return;
      const now = ctx.currentTime;
      for (let i = 0; i < 4; i++) {
        const t = now + i * 0.09;
        pulseGain.gain.setValueAtTime(0.0001, t);
        pulseGain.gain.linearRampToValueAtTime(1, t + 0.018);
        pulseGain.gain.linearRampToValueAtTime(0.0001, t + 0.065);
      }
      this.timers.push(window.setTimeout(pulse, 1400 + Math.random() * 1800));
    };
    this.timers.push(window.setTimeout(pulse, 900));
  }

  public triggerDistantThunder() {
    if (!this.isRunning || !this.ctx || !this.masterGain || this.isMuted) return;
    if (this.activeEnv !== 'storm_atmosphere' && this.activeEnv !== 'rain_thunderstorm') return;
    const thunderScale = Math.max(0, Math.min(1, this.mixer.thunder));
    if (thunderScale < 0.03) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(ctx, 'brown', 5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(145, now);
    filter.frequency.exponentialRampToValueAtTime(52, now + 4.4);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.55 * thunderScale, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.18 * thunderScale, now + 1.6);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 4.6);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 4.7);
  }

  private clearLayers() {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
    for (const fn of this.stopFns) fn();
    this.stopFns = [];
    this.forestGain = null;
    this.rainGain = null;
    this.windGain = null;
  }

  private getChannelWeights(env: LivingEnvironmentId) {
    switch (env) {
      case 'rain_morning':
        return { forest: 0.75, rain: 0.65, wind: 0.4 };
      case 'rain_heavy':
        return { forest: 0.45, rain: 1.0, wind: 0.65 };
      case 'rain_thunderstorm':
      case 'storm_atmosphere':
        return { forest: 0.35, rain: 1.0, wind: 0.9 };
      case 'rain_evening':
        return { forest: 0.7, rain: 0.7, wind: 0.5 };
      case 'rain_night':
        return { forest: 0.6, rain: 0.55, wind: 0.45 };
      case 'rainy_forest':
        return { forest: 0.55, rain: 0.85, wind: 0.5 };
      case 'peaceful_meadow':
        return { forest: 0.55, rain: 0, wind: 0.75 };
      case 'deep_forest':
        return { forest: 0.85, rain: 0, wind: 0.55 };
      case 'mountain_serenity':
        return { forest: 0.5, rain: 0, wind: 0.7 };
      case 'night_forest':
        return { forest: 0.65, rain: 0, wind: 0.4 };
    }
  }

  private buildEnvironment(env: LivingEnvironmentId) {
    const ctx = this.ctx;
    const dest = this.masterGain;
    if (!ctx || !dest) return;

    this.forestGain = ctx.createGain();
    this.rainGain = ctx.createGain();
    this.windGain = ctx.createGain();
    this.forestGain.connect(dest);
    this.rainGain.connect(dest);
    this.windGain.connect(dest);

    // Forest Ambience Channel
    this.addLoopingNoise(ctx, this.forestGain, 'brown', 'lowpass', 300, 0.7, 0.35, 0.08, 90);
    if (env === 'peaceful_meadow' || env === 'deep_forest' || env === 'rain_morning' || env === 'mountain_serenity') {
      this.scheduleBirds(ctx, this.forestGain, env === 'rain_morning' ? 0.45 : 0.8);
    }
    if (env === 'night_forest' || env === 'rain_night') {
      this.scheduleCrickets(ctx, this.forestGain);
    }

    // Wind Channel
    this.addLoopingNoise(ctx, this.windGain, 'pink', 'bandpass', 580, 1.15, 0.28, 0.11, 220);

    // Rain Channel (only layered for rainy / storm environments)
    const isRainEnv =
      env === 'rainy_forest' ||
      env === 'storm_atmosphere' ||
      env.startsWith('rain_');
    if (isRainEnv) {
      const isHeavy = env === 'rain_heavy' || env === 'rain_thunderstorm' || env === 'storm_atmosphere';
      this.addLoopingNoise(ctx, this.rainGain, 'pink', 'bandpass', isHeavy ? 1450 : 1200, 0.55, isHeavy ? 0.65 : 0.46, 0.08, 170);
      this.addLoopingNoise(ctx, this.rainGain, 'white', 'highpass', isHeavy ? 2800 : 3400, 0.7, isHeavy ? 0.12 : 0.07);
    }

    this.applyMixerGains(env);
  }

  private applyMixerGains(env: LivingEnvironmentId) {
    if (!this.ctx) return;
    const w = this.getChannelWeights(env);
    const now = this.ctx.currentTime;
    if (this.forestGain) {
      this.forestGain.gain.setTargetAtTime(w.forest * this.mixer.forest, now, 0.15);
    }
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(w.rain * this.mixer.rain, now, 0.15);
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(w.wind * this.mixer.wind, now, 0.15);
    }
  }

  public sync(params: {
    wallpaperId: WallpaperId;
    enabled: boolean;
    muted: boolean;
    volume: number;
    mixer?: AudioMixerSettings;
  }) {
    this.targetVolume = Math.max(0, Math.min(1, params.volume));
    this.isMuted = params.muted;
    if (params.mixer) {
      this.mixer = {
        forest: Math.max(0, Math.min(1, params.mixer.forest)),
        rain: Math.max(0, Math.min(1, params.mixer.rain)),
        wind: Math.max(0, Math.min(1, params.mixer.wind)),
        thunder: Math.max(0, Math.min(1, params.mixer.thunder)),
      };
    }

    if (!params.enabled || !isLivingEnvironment(params.wallpaperId)) {
      this.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => { /* waits for next user gesture */ });
    }

    if (!this.isRunning || this.activeEnv !== params.wallpaperId) {
      this.clearLayers();
      this.activeEnv = params.wallpaperId;
      this.isRunning = true;
      this.buildEnvironment(params.wallpaperId);
    } else {
      this.applyMixerGains(params.wallpaperId);
    }

    const effectiveGain = this.isMuted ? 0 : this.targetVolume * 0.72;
    this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
    this.masterGain.gain.setTargetAtTime(effectiveGain, ctx.currentTime, 0.16);
  }

  public stop() {
    this.isRunning = false;
    this.activeEnv = null;
    if (this.ctx && this.masterGain) {
      try {
        this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
      } catch { /* noop */ }
    }
    window.setTimeout(() => {
      if (!this.isRunning) {
        this.clearLayers();
      }
    }, 280);
  }
}

export const natureAudio = new NatureAudioEngine();
