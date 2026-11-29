// Watching a friend's game or lesson, and pointing at it to help. A small
// live picture sits on the screen whenever someone on the level is in an
// activity; a tap opens it large. A tap on the large picture says "look
// here" to them and to everyone watching.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface Show { name: string; title: string; frame: string; caption: string; age: number }

export class Watch {
  onPoint: (to: string, x: number, y: number) => void = () => {};
  /** told whose activity is open large ("" for nobody), so only then is the full stream sent here */
  onWatch: (who: string) => void = () => {};
  private told = "";
  private shows = new Map<string, Show>();
  private watching = "";
  private pillFor = "";

  constructor() {
    $("show-pill").onclick = () => {
      if (!this.pillFor) return;
      this.watching = this.pillFor;
      this.draw();
    };
    $("watch-close").onclick = () => this.close();
    $<HTMLImageElement>("watch-frame").addEventListener("pointerdown", (e) => {
      const img = e.currentTarget as HTMLImageElement;
      if (!this.watching || !img.naturalWidth) return;
      // the picture is fitted inside its box: find where it really is before saying where he tapped
      const r = img.getBoundingClientRect();
      const k = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
      const w = img.naturalWidth * k;
      const h = img.naturalHeight * k;
      const x = (e.clientX - (r.left + (r.width - w) / 2)) / w;
      const y = (e.clientY - (r.top + (r.height - h) / 2)) / h;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      this.onPoint(this.watching, x, y);
      // his own tap shows at once; the picture that comes back will carry it too
      const ring = document.createElement("i");
      ring.className = "ring";
      ring.style.left = `${e.clientX - r.left}px`;
      ring.style.top = `${e.clientY - r.top}px`;
      $("watch-stage").appendChild(ring);
      setTimeout(() => ring.remove(), 900);
    });
  }

  get open(): boolean {
    return !$("watch").hidden;
  }

  /** who he is watching, or "" */
  get who(): string {
    return this.watching;
  }

  close(): void {
    this.watching = "";
    this.draw();
  }

  /** A new level, or the connection came back: nobody here is being watched, and the room knows of none. */
  reset(): void {
    this.shows.clear();
    this.watching = "";
    this.told = "";
    this.draw();
  }

  /** A picture of someone's activity arrived, or word that it is over (frame null). */
  update(from: string, name: string, title: string, frame: string | null, caption: string): void {
    if (frame === null) this.shows.delete(from);
    else this.shows.set(from, { name, title, frame, caption, age: 0 });
    this.draw();
  }

  /** Someone who left, or went quiet, is not playing anything any more. */
  forget(from: string): void {
    if (this.shows.delete(from)) this.draw();
  }

  tick(dt: number): void {
    let gone = false;
    for (const [from, s] of this.shows) {
      s.age += dt;
      // a small picture comes every few seconds while it is not open large: give it time
      if (s.age > 10) {
        this.shows.delete(from);
        gone = true;
      }
    }
    if (gone) this.draw();
  }

  private draw(): void {
    if (this.watching && !this.shows.has(this.watching)) this.watching = "";
    if (this.told !== this.watching) {
      this.told = this.watching;
      this.onWatch(this.watching);
    }
    const s = this.watching ? this.shows.get(this.watching)! : null;
    $("watch").hidden = !s;
    if (s) {
      $("watch-title").textContent = `Watching ${s.name}: ${s.title}`;
      $<HTMLImageElement>("watch-frame").src = s.frame;
      $("watch-caption").textContent = s.caption;
      $("watch-caption").hidden = !s.caption;
    }
    // the small live picture: the first activity going on that he is not already watching
    const first = [...this.shows.entries()].find(([from]) => from !== this.watching);
    this.pillFor = !s && first ? first[0] : "";
    $("show-pill").hidden = !this.pillFor;
    if (this.pillFor) {
      const p = first![1];
      $<HTMLImageElement>("show-thumb").src = p.frame;
      $("show-text").textContent = `${p.name} is in ${p.title}. Tap to watch and help.`;
    }
  }
}
