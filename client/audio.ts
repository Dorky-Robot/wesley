// Effects are made here from oscillators and noise. Voices and music are
// files made ahead of time (scripts/voice.ts); a line that was never voiced
// is simply silent, and without the music files the old wandering tune plays.

import { voiceKey } from "../shared/story";
import voiced from "./voice.json";

const VOICED = new Set(voiced as string[]);

type Sfx = "swing" | "hit" | "bow" | "coin" | "right" | "wrong" | "page" | "hurt" | "zap" | "poof" | "step" | "talk" | "flip" | "honk" | "car";

export class Audio {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer = 0;
  on = localStorage.getItem("wesley.sound") !== "off";
  private talking: HTMLAudioElement | null = null;
  private tracks: Record<string, HTMLAudioElement> = {};
  private want: "explore" | "warden" = "explore";
  private noFiles = false;

  /** Browsers only let sound start from a tap or a key. */
  unlock(): void {
    if (this.ctx) return void this.ctx.resume();
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.out = this.ctx.createGain();
    this.out.gain.value = this.on ? 0.5 : 0;
    this.out.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.16;
    const echo = this.ctx.createDelay(1);
    echo.delayTime.value = 0.42;
    const fb = this.ctx.createGain();
    fb.gain.value = 0.35;
    this.musicGain.connect(this.out);
    this.musicGain.connect(echo);
    echo.connect(fb);
    fb.connect(echo);
    fb.connect(this.out);
    for (const name of ["explore", "warden"]) {
      const el = new window.Audio(`/music/${name}.mp3`);
      el.loop = true;
      el.volume = 0;
      el.preload = "auto";
      el.onerror = () => (this.noFiles = true);
      this.tracks[name] = el;
    }
  }

  /** Which music should be playing. */
  track(name: "explore" | "warden"): void {
    this.want = name;
  }

  toggle(): boolean {
    this.on = !this.on;
    localStorage.setItem("wesley.sound", this.on ? "on" : "off");
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(this.on ? 0.5 : 0, this.ctx.currentTime, 0.05);
    if (!this.on) {
      this.talking?.pause();
      for (const el of Object.values(this.tracks)) el.pause();
    }
    return this.on;
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, dest?: AudioNode): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, c.currentTime + at);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + at + dur);
    g.gain.setValueAtTime(0, c.currentTime + at);
    g.gain.linearRampToValueAtTime(vol, c.currentTime + at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, c.currentTime + at + dur);
    o.connect(g).connect(dest ?? this.out!);
    o.start(c.currentTime + at);
    o.stop(c.currentTime + at + dur + 0.05);
  }

  private noise(at: number, dur: number, vol: number, from: number, to: number): void {
    const c = this.ctx!;
    const len = Math.ceil(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.setValueAtTime(from, c.currentTime + at);
    f.frequency.exponentialRampToValueAtTime(to, c.currentTime + at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, c.currentTime + at);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + at + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(c.currentTime + at);
  }

  play(s: Sfx): void {
    if (!this.ctx || !this.on) return;
    switch (s) {
      case "swing": return this.noise(0, 0.16, 0.5, 900, 3200);
      case "hit": this.noise(0, 0.09, 0.6, 500, 150); return this.tone(170, 0, 0.12, "square", 0.18, 80);
      case "bow": this.tone(220, 0, 0.14, "triangle", 0.3, 520); return this.noise(0.02, 0.18, 0.25, 2500, 900);
      case "coin": this.tone(1318, 0, 0.09, "square", 0.12); return this.tone(1760, 0.07, 0.2, "square", 0.12);
      case "right": this.tone(660, 0, 0.14, "triangle", 0.3); return this.tone(990, 0.1, 0.28, "triangle", 0.3);
      case "wrong": this.tone(196, 0, 0.3, "sawtooth", 0.16, 130); return;
      case "page": [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, i * 0.09, 0.5, "triangle", 0.28)); return;
      case "hurt": this.tone(330, 0, 0.22, "sawtooth", 0.2, 110); return;
      case "zap": this.tone(880, 0, 0.35, "sine", 0.25, 110); return;
      case "poof": return this.noise(0, 0.35, 0.4, 1200, 200);
      case "talk": this.tone(520 + Math.random() * 180, 0, 0.07, "sine", 0.14); return;
      case "flip": this.tone(1200, 0, 0.1, "sine", 0.2, 1900); return;
      // two notes at once, the way a car horn is
      case "honk": this.tone(392, 0, 0.3, "square", 0.16); return this.tone(494, 0, 0.3, "square", 0.16);
      // an electric car starting: a hum that climbs
      case "car": this.tone(110, 0, 0.5, "sawtooth", 0.14, 330); return this.tone(660, 0.12, 0.4, "sine", 0.12, 1320);
      case "step": return;
    }
  }

  /** Say a line aloud, if it was voiced ahead of time. A new line cuts off the one before. */
  speak(text: string): void {
    this.talking?.pause();
    this.talking = null;
    if (!this.on || !this.ctx || !VOICED.has(voiceKey(text))) return;
    const el = new window.Audio(`/voice/${voiceKey(text)}.mp3`);
    el.volume = 1;
    el.onended = () => this.talking === el && (this.talking = null);
    void el.play().catch(() => {});
    this.talking = el;
  }

  hush(): void {
    this.talking?.pause();
    this.talking = null;
  }

  /** A slow, wandering tune in a five-note scale; it never repeats and never ends. */
  music(dt: number): void {
    if (!this.ctx || !this.on || !this.musicGain) return;
    if (!this.noFiles) {
      // the made music: fade toward whichever track is wanted, and step back while someone speaks
      const duck = this.talking ? 0.45 : 1;
      for (const [name, el] of Object.entries(this.tracks)) {
        const target = name === this.want ? (name === "warden" ? 0.42 : 0.3) * duck : 0;
        el.volume = Math.max(0, Math.min(1, el.volume + Math.sign(target - el.volume) * Math.min(Math.abs(target - el.volume), dt * 0.5)));
        if (target > 0 && el.paused) void el.play().catch(() => {});
        if (target === 0 && el.volume === 0 && !el.paused) el.pause();
      }
      return;
    }
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = 0.5 + Math.random() * 1.6;
    const scale = [261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
    const f = scale[Math.floor(Math.random() * scale.length)]!;
    this.tone(f, 0, 1.6, "sine", 0.5, undefined, this.musicGain);
    if (Math.random() < 0.3) this.tone(f / 2, 0, 2.2, "triangle", 0.35, undefined, this.musicGain);
  }
}
