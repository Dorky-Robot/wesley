import { type ClientMsg, SHOW_MAX } from "../../shared/protocol";

// What I am doing in a game or a lesson, sent to the others on the level as a
// small picture a few times a second (Felix, 2026-11-28: "there should be a
// way for us to all see the same activity so we could help"). It is a picture
// of the screen and not the game's insides, so every activity there is, and
// every one to come, can be watched without a line written for it. It goes
// over the same connection as the game: nothing new has to get through
// anyone's network.

const EVERY = 0.2; // seconds between pictures
const WIDE = 640; // pixels across: enough to read a gate's number, small enough to send

export class Sharer {
  private small = document.createElement("canvas");
  private wait = 0;
  private live = false;

  /** Call every frame with the canvas of the activity on screen, or null when there is none. */
  tick(dt: number, shown: { canvas: HTMLCanvasElement; title: string; caption: string } | null, watched: boolean, send: (m: ClientMsg) => void): void {
    if (!shown || !watched) {
      if (this.live) send({ t: "show", title: "", frame: null });
      this.live = false;
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = EVERY;
    const { canvas } = shown;
    if (!canvas.width || !canvas.height) return;
    const w = Math.min(WIDE, canvas.width);
    const h = Math.max(1, Math.round((canvas.height / canvas.width) * w));
    if (this.small.width !== w || this.small.height !== h) {
      this.small.width = w;
      this.small.height = h;
    }
    const g = this.small.getContext("2d")!;
    g.drawImage(canvas, 0, 0, w, h);
    // a busy picture is sent a little rougher rather than not at all
    let frame = "";
    for (const quality of [0.6, 0.45, 0.3, 0.18]) {
      frame = this.small.toDataURL("image/jpeg", quality);
      if (frame.length <= SHOW_MAX) break;
    }
    if (frame.length > SHOW_MAX) return;
    this.live = true;
    send({ t: "show", title: shown.title, frame, caption: shown.caption });
  }
}
