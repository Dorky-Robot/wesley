import qrcode from "qrcode-generator";

// Inviting someone from inside the game (Felix, 2026-11-28: "make it so
// someone can scan a QR code", from "an account with admit rights"). Only a
// link marked admin on the box sees any of this: the server refuses everyone
// else. A link is shown as a code to scan with a phone or tablet camera, and
// scanning it signs that device in as that person.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface Person { name: string; token: string; admin: boolean; off: boolean; you: boolean; pages: number; level: number }

const linkOf = (token: string) => `${location.origin}/join/${token}`;

/** Draw a link as a QR code: dark squares on white, with the quiet edge a camera needs. */
export function drawCode(canvas: HTMLCanvasElement, text: string): void {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const cell = Math.max(4, Math.floor(720 / (n + quiet * 2)));
  canvas.width = canvas.height = cell * (n + quiet * 2);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
}

export class Invites {
  private shown = "";

  constructor(private onTyping: (typing: boolean) => void) {
    const name = $<HTMLInputElement>("people-name");
    name.onfocus = () => this.onTyping(true);
    name.onblur = () => this.onTyping(false);
    name.onkeydown = (e) => e.stopPropagation();
    $<HTMLFormElement>("people-new").onsubmit = (e) => {
      e.preventDefault();
      void this.invite(name.value);
    };
    $("qr-close").onclick = () => this.close();
    $("invite-close").onclick = () => this.close();
    $("qr-copy").onclick = () => {
      void navigator.clipboard?.writeText(this.shown).then(() => ($("qr-copy").textContent = "Copied"), () => {});
    };
  }

  get open(): boolean {
    return !$("qr").hidden || !$("invite").hidden;
  }

  /** The panel behind the invite button: a name to invite, and everyone who already has a link. */
  openPanel(): void {
    $("invite").hidden = false;
    void this.refresh();
  }

  /** Closes the code if one is showing; otherwise the panel. */
  close(): void {
    if (!$("qr").hidden) {
      $("qr").hidden = true;
      this.shown = "";
    } else {
      // a name box that vanishes while it has the keyboard may never say it lost it: say so for it
      $<HTMLInputElement>("people-name").blur();
      this.onTyping(false);
      $("invite").hidden = true;
    }
  }

  /**
   * Everyone who has a link. Each can be shown as a code again (a new tablet), renamed, or turned off;
   * a link that is off is kept, with its player's progress, and can be turned back on or deleted for good.
   */
  async refresh(): Promise<void> {
    const list = $("people-list");
    try {
      const res = await fetch("/api/invites", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      const { people } = (await res.json()) as { people: Person[] };
      list.innerHTML = "";
      for (const p of people.filter((x) => !x.off)) list.appendChild(this.row(p));
      const off = people.filter((x) => x.off);
      if (off.length) {
        const h = document.createElement("h3");
        h.textContent = "Turned off";
        list.appendChild(h);
        for (const p of off) list.appendChild(this.row(p));
      }
      this.note("");
    } catch {
      list.innerHTML = "";
      this.note("The list needs a connection. Try again in a moment.");
    }
  }

  private row(p: Person): HTMLElement {
    const row = document.createElement("div");
    row.className = p.off ? "person off" : "person";
    row.dataset.name = p.name;
    const button = (label: string, fn: () => void, kind = "") => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      if (kind) b.className = kind;
      b.onclick = fn;
      return b;
    };
    const text = (tag: string, words: string, kind = "") => {
      const el = document.createElement(tag);
      el.textContent = words;
      if (kind) el.className = kind;
      return el;
    };
    const plain = () => {
      const who = document.createElement("div");
      who.className = "who";
      const about = [p.you ? "you" : "", p.admin ? "can invite" : "", `level ${p.level}`, `${p.pages} ${p.pages === 1 ? "page" : "pages"}`].filter(Boolean).join(" · ");
      who.append(text("b", p.name), text("span", about));
      const acts = document.createElement("div");
      acts.className = "acts";
      if (p.off) acts.append(button("Turn back on", () => void this.change(p, { off: false })), button("Delete", confirmGone));
      else {
        acts.append(button("Show code", () => this.show(p.name, p.token)), button("Rename", rename));
        // nobody turns off the link they came in by
        if (!p.you) acts.append(button("Turn off", confirmOff));
      }
      row.replaceChildren(who, acts);
    };
    const rename = () => {
      const form = document.createElement("form");
      form.className = "edit";
      const input = document.createElement("input");
      input.maxLength = 16;
      input.value = p.name;
      input.setAttribute("aria-label", `A new name for ${p.name}`);
      input.onfocus = () => this.onTyping(true);
      input.onblur = () => this.onTyping(false);
      input.onkeydown = (e) => e.stopPropagation();
      const save = button("Save", () => {}, "primary");
      save.type = "submit";
      // a box that is taken away while it has the keyboard may never say it lost it: say so for it
      form.append(input, save, button("Cancel", () => {
        input.blur();
        this.onTyping(false);
        plain();
      }));
      form.onsubmit = (e) => {
        e.preventDefault();
        input.blur();
        void this.change(p, { name: input.value });
      };
      row.replaceChildren(form);
      input.focus();
      input.select();
    };
    const confirmOff = () => {
      const ask = document.createElement("div");
      ask.className = "ask";
      ask.append(
        text("p", `Turn off ${p.name}'s link? Every device signed in with it is signed out. Their pages and coins are kept, and you can turn it back on.`),
        button("Turn it off", () => void this.change(p, { off: true }), "danger"),
        button("Keep it", plain),
      );
      row.replaceChildren(ask);
    };
    const confirmGone = () => {
      const ask = document.createElement("div");
      ask.className = "ask";
      ask.append(
        text("p", `Delete ${p.name} for good? Their link, pages, coins and cars are erased. This cannot be undone.`),
        button("Delete for good", () => void this.change(p, { gone: true }), "danger"),
        button("Keep", plain),
      );
      row.replaceChildren(ask);
    };
    plain();
    return row;
  }

  private async change(p: Person, what: { name?: string; off?: boolean; gone?: boolean }): Promise<void> {
    try {
      const res = await fetch(`/api/invites/${p.token}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what) });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      await this.refresh();
      if (!res.ok) this.note(body.error ?? "That did not work. Try again in a moment.");
    } catch {
      this.note("That needs a connection. Try again in a moment.");
    }
  }

  private note(text: string): void {
    $("people-note").textContent = text;
    $("people-note").hidden = !text;
  }

  private async invite(raw: string): Promise<void> {
    const name = raw.trim();
    if (!name) return this.note("Type the name of the person you are inviting.");
    try {
      const res = await fetch("/api/invites", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const body = (await res.json().catch(() => ({}))) as { name?: string; token?: string; error?: string };
      if (!res.ok || !body.token) return this.note(body.error ?? "That did not work. Try again in a moment.");
      $<HTMLInputElement>("people-name").value = "";
      $<HTMLInputElement>("people-name").blur();
      this.show(body.name ?? name, body.token);
      void this.refresh();
    } catch {
      this.note("That needs a connection. Try again in a moment.");
    }
  }

  private show(name: string, token: string): void {
    this.shown = linkOf(token);
    $("qr-name").textContent = `${name}'s way in`;
    $("qr-link").textContent = this.shown;
    $("qr-copy").textContent = "Copy the link";
    drawCode($<HTMLCanvasElement>("qr-code"), this.shown);
    $("qr").hidden = false;
  }
}
