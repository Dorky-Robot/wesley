import type { Audio } from "../audio";

// A film: one of the cut scenes made in Blender (art/*.py, rendered on mac2024), shown full screen with
// a line of the story told over it. Felix, 2026-11-28: "use blender to generate higher quality graphics
// and cut scenes". It is a file fetched when it is wanted, so it needs a connection; without one, or on
// a browser that cannot play it, the story simply goes on without the picture.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Film {
  private done: (() => void) | null = null;
  private since = 0;

  constructor(private audio: Audio) {
    $("film-next").onclick = () => this.end();
    const v = $<HTMLVideoElement>("film-video");
    // it cannot be had (no connection, no decoder): go on at once, as if it had been watched
    v.onerror = () => this.end(true);
    // when it has run out it holds its last frame until he goes on
  }

  get active(): boolean {
    return !!this.done;
  }

  /** for the proof: is it really playing? */
  debug() {
    const v = $<HTMLVideoElement>("film-video");
    return { active: this.active, at: v.currentTime, length: v.duration || 0, src: v.currentSrc };
  }

  play(name: string, who: string, line: string, done: () => void): void {
    const v = $<HTMLVideoElement>("film-video");
    this.done = done;
    this.since = performance.now();
    $("film-who").textContent = who;
    $("film-text").textContent = line;
    $("film").hidden = false;
    v.src = `/film/${name}.mp4`;
    v.currentTime = 0;
    // muted and inline, so a phone lets it start by itself; the voice is the game's own
    void v.play().catch(() => this.end(true));
    this.audio.hush();
    this.audio.speak(line);
  }

  /** `now`: even if it has only just begun */
  end(now = false): void {
    const done = this.done;
    if (!done || (!now && performance.now() - this.since < 1200)) return;
    this.done = null;
    const v = $<HTMLVideoElement>("film-video");
    v.pause();
    v.removeAttribute("src");
    v.load();
    $("film").hidden = true;
    this.audio.hush();
    done();
  }

  /** returns true when the key was the film's */
  key(k: string): boolean {
    if (!this.done) return false;
    if (k === "Enter" || k === " " || k === "e" || k === "Escape") this.end();
    return true;
  }
}
