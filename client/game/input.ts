// One set of intentions, three ways to give them: touch (first, this is
// played on a tablet), keyboard and mouse, and a gamepad.

export class Input {
  moveX = 0;
  moveZ = 0;
  bowHeld = false;
  /** set true to stop reading the keyboard while someone types */
  typing = false;
  private keys = new Set<string>();
  private queued = { swing: false, dash: false, act: false, bowUp: false };
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private padBow = false;
  private padPrev: boolean[] = [];
  private keyBow = false;
  private touchBow = false;
  readonly touch = matchMedia("(pointer: coarse)").matches;
  onKey: (key: string) => boolean = () => false;

  constructor(canvas: HTMLCanvasElement) {
    addEventListener("keydown", (e) => {
      if (this.typing) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (this.onKey(k)) return void e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (k === " " || k === "j") this.queued.swing = true;
      if (k === "k" || k === "f") this.keyBow = true;
      if (k === "Shift" || k === "l") this.queued.dash = true;
      if (k === "e") this.queued.act = true;
      if ([" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) e.preventDefault();
    });
    addEventListener("keyup", (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
      if ((k === "k" || k === "f") && this.keyBow) {
        this.keyBow = false;
        this.queued.bowUp = true;
      }
    });
    addEventListener("blur", () => {
      this.keys.clear();
      this.keyBow = false;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("mousedown", (e) => {
      if (this.touch) return;
      if (e.button === 0) this.queued.swing = true;
      if (e.button === 2) this.keyBow = true;
    });
    addEventListener("mouseup", (e) => {
      if (e.button === 2 && this.keyBow) {
        this.keyBow = false;
        this.queued.bowUp = true;
      }
    });

    // An iPhone keeps a touch for itself (to scroll, to swipe back, to zoom, to select) unless the page
    // claims it, touch by touch: `touch-action` in the styles is not enough for Safari. Without this the
    // stick and the held bow were taken from under the thumb (Felix, 2026-11-28: on an iPhone 17 Pro
    // Max "it doesn't work for the controls"). Things that are tapped once and use `click` are left alone.
    const claim = (el: Element | null) => {
      for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) el?.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    };
    for (const id of ["stick", "btn-sword", "btn-bow", "btn-dash", "act", "view", "labels", "mini-canvas", "lesson-canvas"]) claim(document.getElementById(id));
    // a drag anywhere that is not a list to scroll or a box to type in must not move the page
    document.addEventListener("touchmove", (e) => {
      const t = e.target as Element | null;
      if (!t?.closest?.(".card, #atlas, #skills, #invite, input, textarea")) e.preventDefault();
    }, { passive: false });
    // Safari's own pinch (its double-tap zoom is turned off in the styles, button by button: stopping
    // it here would also swallow the second of two quick taps on Next)
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });

    // the left thumb: a stick that appears where the thumb lands
    const zone = document.getElementById("stick")!;
    const nub = document.getElementById("nub")!;
    const place = () => (nub.style.transform = `translate(${this.stick.x * 44}px, ${this.stick.y * 44}px)`);
    zone.addEventListener("pointerdown", (e) => {
      zone.setPointerCapture(e.pointerId);
      const r = zone.getBoundingClientRect();
      this.stick = { id: e.pointerId, ox: r.left + r.width / 2, oy: r.top + r.height / 2, x: 0, y: 0 };
      this.moveStick(e);
      place();
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.stick.id) return;
      this.moveStick(e);
      place();
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== this.stick.id) return;
      this.stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
      place();
    };
    zone.addEventListener("pointerup", up);
    zone.addEventListener("pointercancel", up);

    const press = (id: string, down: () => void, release?: () => void) => {
      const el = document.getElementById(id)!;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add("down");
        down();
      });
      const end = () => {
        if (!el.classList.contains("down")) return;
        el.classList.remove("down");
        release?.();
      };
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    };
    press("btn-sword", () => (this.queued.swing = true));
    press("btn-dash", () => (this.queued.dash = true));
    press("btn-bow", () => (this.touchBow = true), () => {
      this.touchBow = false;
      this.queued.bowUp = true;
    });
    press("act", () => (this.queued.act = true));
  }

  private moveStick(e: PointerEvent): void {
    let x = (e.clientX - this.stick.ox) / 52;
    let y = (e.clientY - this.stick.oy) / 52;
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    this.stick.x = x;
    this.stick.y = y;
  }

  /** Call once a frame. */
  update(): void {
    let x = 0;
    let z = 0;
    if (!this.typing) {
      const k = this.keys;
      if (k.has("a") || k.has("ArrowLeft")) x -= 1;
      if (k.has("d") || k.has("ArrowRight")) x += 1;
      if (k.has("w") || k.has("ArrowUp")) z -= 1;
      if (k.has("s") || k.has("ArrowDown")) z += 1;
    }
    if (this.stick.id >= 0) {
      x = this.stick.x;
      z = this.stick.y;
    }
    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      const az = pad.axes[1] ?? 0;
      if (Math.hypot(ax, az) > 0.25) {
        x = ax;
        z = az;
      }
      const b = (i: number) => !!pad.buttons[i]?.pressed;
      const edge = (i: number) => b(i) && !this.padPrev[i];
      if (edge(2) || edge(5)) this.queued.swing = true;
      if (edge(1)) this.queued.dash = true;
      if (edge(0)) this.queued.act = true;
      const bow = b(3) || b(7);
      if (this.padBow && !bow) this.queued.bowUp = true;
      this.padBow = bow;
      this.padPrev = pad.buttons.map((bb) => bb.pressed);
    }
    const m = Math.hypot(x, z);
    if (m > 1) {
      x /= m;
      z /= m;
    }
    this.moveX = x;
    this.moveZ = z;
    this.bowHeld = this.keyBow || this.touchBow || this.padBow;
  }

  take(what: "swing" | "dash" | "act" | "bowUp"): boolean {
    const v = this.queued[what];
    this.queued[what] = false;
    return v;
  }

  clear(): void {
    this.queued = { swing: false, dash: false, act: false, bowUp: false };
  }
}
