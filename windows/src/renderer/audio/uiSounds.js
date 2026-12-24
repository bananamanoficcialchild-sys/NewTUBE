/**
 * Exact Web Audio port of Android HapticSounds.java — all 30 unique signatures,
 * 6 physical acoustic timbres, F-major / D-minor pentatonic register, and
 * 4 round-robin micro-variations per signature (30 × 4 = 120 organic sounds).
 */
const SAMPLE_RATE = 44100;
const VARIANT_PITCH = [0.978, 1.0, 1.022, 1.045];
const VARIANT_HARM = [0.88, 1.0, 1.08, 0.94];
const VARIANT_DUR = [0.94, 1.0, 1.06, 0.98];

const T = {
  WATER: 'WATER_DROP',
  MARIMBA: 'GLASS_MARIMBA',
  CHIME: 'CRYSTAL_CHIME',
  THUMP: 'VELVET_THUMP',
  CLICK: 'CERAMIC_CLICK',
  WHOOSH: 'AIR_WHOOSH'
};

export const SOUND_SPECS = {
  navTab: [[T.MARIMBA, 0, 46, 587.33, 523.25, 0.42, 0.30, 0.03]],
  navDragTick: [[T.CLICK, 0, 18, 783.99, 698.46, 0.24, 0.18, 0.14]],
  navigateBack: [[T.WHOOSH, 0, 32, 523.25, 392.0, 0.34, 0.24, 0.16], [T.WHOOSH, 28, 36, 349.23, 293.66, 0.28, 0.20, 0.12]],
  searchAction: [[T.CHIME, 0, 34, 523.25, 523.25, 0.32, 0.26, 0.02], [T.CHIME, 26, 52, 783.99, 783.99, 0.44, 0.32, 0.02]],
  musicModeSwitch: [
    [T.CHIME, 0, 46, 349.23, 349.23, 0.30, 0.28, 0.01],
    [T.CHIME, 34, 52, 440.0, 440.0, 0.34, 0.30, 0.01],
    [T.CHIME, 68, 58, 523.25, 523.25, 0.38, 0.32, 0.01],
    [T.CHIME, 102, 86, 698.46, 698.46, 0.44, 0.36, 0.0]
  ],
  menuRow: [[T.MARIMBA, 0, 34, 440.0, 392.0, 0.36, 0.26, 0.03]],
  like: [[T.WATER, 0, 34, 349.23, 523.25, 0.38, 0.22, 0.02], [T.WATER, 46, 54, 523.25, 783.99, 0.50, 0.28, 0.02]],
  dislike: [[T.THUMP, 0, 48, 220.0, 155.56, 0.48, 0.28, 0.02], [T.THUMP, 40, 44, 146.83, 110.0, 0.34, 0.22, 0.01]],
  subscribe: [
    [T.CHIME, 0, 42, 523.25, 523.25, 0.32, 0.28, 0.01],
    [T.CHIME, 32, 48, 659.25, 659.25, 0.38, 0.30, 0.01],
    [T.CHIME, 64, 78, 783.99, 783.99, 0.48, 0.34, 0.01]
  ],
  saveAction: [[T.CLICK, 0, 22, 440.0, 349.23, 0.40, 0.22, 0.18], [T.MARIMBA, 36, 40, 659.25, 698.46, 0.44, 0.28, 0.02]],
  shareAction: [[T.WHOOSH, 0, 32, 440.0, 659.25, 0.32, 0.24, 0.16], [T.WHOOSH, 24, 42, 587.33, 880.0, 0.38, 0.28, 0.14]],
  commentAction: [[T.WATER, 0, 34, 311.13, 587.33, 0.40, 0.20, 0.02], [T.WATER, 27, 32, 466.16, 698.46, 0.34, 0.18, 0.01]],
  downloadAction: [[T.THUMP, 0, 44, 392.0, 261.63, 0.46, 0.26, 0.03], [T.MARIMBA, 38, 48, 293.66, 220.0, 0.38, 0.24, 0.02]],
  playerControl: [[T.CLICK, 0, 24, 523.25, 415.30, 0.42, 0.22, 0.16]],
  playerPill: [[T.CLICK, 0, 18, 698.46, 622.25, 0.30, 0.20, 0.12], [T.CLICK, 22, 20, 880.0, 783.99, 0.36, 0.22, 0.12]],
  doubleTapHeart: [
    [T.WATER, 0, 36, 440.0, 587.33, 0.36, 0.24, 0.02],
    [T.CHIME, 42, 62, 659.25, 880.0, 0.48, 0.34, 0.01],
    [T.CHIME, 84, 58, 1046.5, 1046.5, 0.34, 0.28, 0.0]
  ],
  scrubSnap: [[T.CLICK, 0, 22, 659.25, 493.88, 0.42, 0.22, 0.15]],
  settingsOption: [[T.MARIMBA, 0, 24, 587.33, 523.25, 0.36, 0.26, 0.03], [T.MARIMBA, 21, 24, 783.99, 698.46, 0.30, 0.22, 0.02]],
  miniPlayerAction: [[T.MARIMBA, 0, 28, 523.25, 466.16, 0.36, 0.24, 0.03]],
  introImpact: [
    [T.THUMP, 0, 105, 110.0, 82.41, 0.56, 0.36, 0.03],
    [T.THUMP, 32, 115, 164.81, 130.81, 0.46, 0.32, 0.01],
    [T.THUMP, 78, 92, 220.0, 196.0, 0.34, 0.28, 0.0]
  ],
  introIgnition: [[T.CHIME, 0, 44, 698.46, 880.0, 0.36, 0.30, 0.01], [T.CHIME, 34, 68, 1046.5, 1174.66, 0.42, 0.34, 0.01]],
  introPortal: [
    [T.WHOOSH, 0, 56, 349.23, 523.25, 0.34, 0.26, 0.14],
    [T.CHIME, 32, 66, 523.25, 698.46, 0.40, 0.32, 0.01],
    [T.CHIME, 66, 76, 783.99, 659.25, 0.34, 0.28, 0.0]
  ],
  tick: [[T.CLICK, 0, 15, 987.77, 830.61, 0.32, 0.18, 0.16]],
  click: [[T.MARIMBA, 0, 30, 493.88, 440.0, 0.40, 0.26, 0.04]],
  longPress: [[T.THUMP, 0, 44, 220.0, 261.63, 0.36, 0.28, 0.02], [T.THUMP, 34, 54, 293.66, 349.23, 0.44, 0.32, 0.02]],
  thresholdEngage: [[T.WATER, 0, 28, 392.0, 587.33, 0.36, 0.22, 0.02], [T.WATER, 24, 36, 587.33, 783.99, 0.44, 0.26, 0.02]],
  thresholdDisengage: [[T.WHOOSH, 0, 28, 523.25, 392.0, 0.34, 0.22, 0.15], [T.WHOOSH, 24, 30, 349.23, 261.63, 0.26, 0.18, 0.10]],
  liquidRefreshSnap: [[T.WATER, 0, 36, 293.66, 698.46, 0.44, 0.26, 0.02], [T.CHIME, 26, 56, 880.0, 1046.5, 0.44, 0.32, 0.01]],
  liquidSettle: [[T.WATER, 0, 32, 466.16, 349.23, 0.34, 0.20, 0.02], [T.WATER, 28, 30, 349.23, 261.63, 0.26, 0.16, 0.01]],
  liquidSlosh: [[T.THUMP, 0, 38, 196.0, 261.63, 0.32, 0.24, 0.02], [T.WATER, 30, 34, 246.94, 174.61, 0.28, 0.18, 0.01]]
};

class UiSoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.55;
    this.cache = new Map();
    this.counters = new Map();
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  configure(enabled, volume) {
    this.enabled = Boolean(enabled);
    this.volume = Math.max(0, Math.min(1, Number(volume ?? 0.55)));
  }

  play(name) {
    if (!this.enabled || this.volume <= 0.01) return;
    const notes = SOUND_SPECS[name];
    if (!notes) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;

    const c = (this.counters.get(name) || 0);
    this.counters.set(name, c + 1);
    const v = c % 4;
    const key = `${name}#${v}`;
    let buf = this.cache.get(key);
    if (!buf) {
      buf = this._synthesize(ctx, notes, v);
      this.cache.set(key, buf);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = this.volume;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  _synthesize(ctx, notes, v) {
    const pm = VARIANT_PITCH[v];
    const hm = VARIANT_HARM[v];
    const dm = VARIANT_DUR[v];

    let maxEndMs = 1;
    for (const [, delay, dur] of notes) {
      const end = delay + Math.max(8, Math.round(dur * dm));
      if (end > maxEndMs) maxEndMs = end;
    }
    const total = Math.max(1, Math.floor(((maxEndMs + 8) * SAMPLE_RATE) / 1000));
    const mix = new Float32Array(total);

    for (const [timbre, delay, dur, startF, endF, g, hMix, nBurst] of notes) {
      const start = Math.floor((delay * SAMPLE_RATE) / 1000);
      const len = Math.max(1, Math.floor((Math.max(8, Math.round(dur * dm)) * SAMPLE_RATE) / 1000));
      const f0 = startF * pm;
      const f1 = endF * pm;
      const harm = hMix * hm;
      const atkMs = timbre === T.THUMP ? 4 : (timbre === T.CLICK ? 1 : 2);
      const atk = Math.max(1, Math.min(len / 3, Math.floor((atkMs * SAMPLE_RATE) / 1000)));
      const rel = Math.max(1, Math.min(len / 2, Math.floor((6 * SAMPLE_RATE) / 1000)));
      const nDec = Math.max(1, Math.floor(0.0014 * SAMPLE_RATE));

      let p1 = 0, p2 = 0, nlp = 0, seed = (v * 0x85ebca6b + start + len) | 0 || 0x1234567;
      for (let i = 0; i < len && (start + i) < total; i++) {
        const t = len <= 1 ? 1 : i / (len - 1);
        const freq = timbre === T.WATER ? f0 + (f1 - f0) * Math.pow(t, 1.55) : f0 + (f1 - f0) * t;
        const dp = (2 * Math.PI * freq) / SAMPLE_RATE;
        p1 += dp;
        p2 += dp * 1.0038;

        let env = timbre === T.CLICK ? Math.exp(-8.5 * t)
          : timbre === T.CHIME ? Math.exp(-2.8 * t)
          : timbre === T.WHOOSH ? Math.pow(Math.sin(Math.PI * t), 0.85) * Math.exp(-1.5 * t)
          : timbre === T.THUMP ? Math.exp(-3.4 * t)
          : Math.exp(-3.8 * t);
        if (i < atk) env *= 0.5 * (1 - Math.cos(Math.PI * i / atk));
        const fromEnd = len - 1 - i;
        if (fromEnd < rel) env *= 0.5 * (1 - Math.cos(Math.PI * fromEnd / rel));

        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
        const white = ((seed & 0xffff) / 32767.5) - 1;

        let s = 0;
        if (timbre === T.WATER) {
          s = (Math.sin(p1) + 0.18 * harm * Math.sin(2 * p1)) * env;
          if (nBurst > 0 && i < nDec * 3) {
            nlp += 0.3 * (white - nlp);
            s += nlp * nBurst * Math.exp(-i / nDec);
          }
        } else if (timbre === T.MARIMBA) {
          const over = 0.36 * harm * Math.exp(-13.3 * t) * Math.sin(p1 * 3.98);
          const mallet = 0.18 * Math.exp(-38 * t) * Math.sin(p1 * 0.5);
          s = (Math.sin(p1) * env) + (over + mallet) * (i < atk ? i / atk : 1);
        } else if (timbre === T.CHIME) {
          s = (0.62 * Math.sin(p1) + 0.38 * Math.sin(p2) + 0.28 * harm * Math.exp(-10 * t) * Math.sin(p1 * 2.756)) * env;
        } else if (timbre === T.THUMP) {
          s = (Math.sin(p1) + 0.24 * harm * Math.exp(-6 * t) * Math.sin(2 * p1)) * env;
        } else if (timbre === T.CLICK) {
          nlp += 0.32 * (white - nlp);
          s = (Math.sin(p1) + 0.24 * harm * Math.exp(-16 * t) * Math.sin(2.41 * p1)) * env * 0.72
            + nlp * Math.max(0.08, nBurst) * Math.exp(-14 * t);
        } else {
          nlp += 0.16 * (white - nlp);
          s = (nlp * Math.max(0.14, nBurst) * 2.2 + 0.45 * Math.sin(p1) + 0.2 * harm * Math.sin(2 * p1)) * env;
        }
        mix[start + i] += g * s;
      }
    }

    const buffer = ctx.createBuffer(1, total, SAMPLE_RATE);
    const out = buffer.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < total; i++) {
      lp += 0.44 * (mix[i] - lp);
      out[i] = Math.tanh(lp * 0.92);
    }
    return buffer;
  }
}

export const uiSounds = new UiSoundEngine();
