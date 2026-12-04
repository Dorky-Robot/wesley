import { Gfx } from "./engine/gfx";
import { Game } from "./game/game";
import { Input } from "./game/input";
import { Audio } from "./audio";
import { Hud } from "./ui/hud";
import { Media } from "./rtc/media";
import { type Link, clearOfflineProgress, forgetProfile, hasOfflineProgress, keepProfile, openLocal, openOnline, savedProfile } from "./net";
import type { Pack } from "../shared/content";
import type { Profile } from "../shared/protocol";
import core from "../content/core-1.json";
import { watchForFaults } from "./oops";
import storyJson from "../content/story.json";
import { type Story, knownName } from "../shared/story";

// Start-up: find out who is playing, connect them to a room (or make one in
// the browser if there is no connection), and hand over to the game.

const pack = core as Pack;
const canvas = document.getElementById("view") as HTMLCanvasElement;
const hud = new Hud();
const gfx = new Gfx(canvas);
const input = new Input(canvas);
const audio = new Audio();
const game = new Game(gfx, hud, input, audio);
(window as unknown as { __wesley: Game }).__wesley = game;

watchForFaults();
// An older browser's canvas has no rounded rectangle, and the game draws with it everywhere (buttons,
// cards, stone textures): without this one line of stand-in, a level would fail to build there.
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radii?: number | DOMPointInit | Iterable<number | DOMPointInit>) {
    const r = Math.max(0, Math.min(typeof radii === "number" ? radii : 0, Math.abs(w) / 2, Math.abs(h) / 2));
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };
}
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1")) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

type Me = { profile: Profile; seed: number; admin?: boolean };
const CLOSED_DOOR = "This is a private world. To come in you need an invite link from Wesley's family. Open your link on this device and you are in.";

function showLogin(): void {
  const cover = document.getElementById("cover")!;
  cover.classList.remove("gone");
  const title = cover.querySelector(".title")!;
  title.innerHTML = `
    <h1>The Lost Atlas</h1>
    <form id="login-form" autocomplete="on">
      <input id="login-email" type="email" placeholder="Email" autocomplete="email" enterkeyhint="next" required>
      <input id="login-pin" type="password" inputmode="numeric" placeholder="PIN" autocomplete="current-password" maxlength="20" enterkeyhint="go" required>
      <label id="login-remember-label"><input id="login-remember" type="checkbox" checked> Remember me</label>
      <button class="primary" type="submit">Sign in</button>
      <p id="login-error" hidden></p>
      <p class="login-hint">Ask Wesley's family for your email and PIN.</p>
    </form>`;
  const form = document.getElementById("login-form") as HTMLFormElement;
  const err = document.getElementById("login-error")!;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    const email = (document.getElementById("login-email") as HTMLInputElement).value.trim();
    const pin = (document.getElementById("login-pin") as HTMLInputElement).value.trim();
    const remember = (document.getElementById("login-remember") as HTMLInputElement).checked;
    if (!email || !pin) return;
    const btn = form.querySelector("button")!;
    btn.disabled = true;
    btn.textContent = "Signing in…";
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, pin, remember }),
      });
      const body = await res.json() as { ok?: boolean; error?: string };
      if (body.ok) return void location.reload();
      err.textContent = body.error ?? "Something went wrong.";
      err.hidden = false;
    } catch {
      err.textContent = "Cannot reach the server right now.";
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign in";
    }
  });
}

async function whoAmI(): Promise<{ me: Me | null; reached: boolean; refused: boolean }> {
  try {
    const res = await fetch("/api/me", { cache: "no-store", credentials: "same-origin" });
    if (res.status === 401) return { me: null, reached: true, refused: true };
    if (!res.ok) return { me: null, reached: false, refused: false };
    return { me: (await res.json()) as Me, reached: true, refused: false };
  } catch {
    return { me: null, reached: false, refused: false };
  }
}

/** Progress made with no connection goes home before anything else. */
async function bringHome(me: Me): Promise<Me> {
  const local = savedProfile();
  if (!hasOfflineProgress() || !local || local.profile.id !== me.profile.id) return me;
  try {
    const res = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(local.profile) });
    if (res.ok) {
      clearOfflineProgress();
      return { ...me, profile: ((await res.json()) as { profile: Profile }).profile };
    }
  } catch {
    /* still offline after all: try again next time */
  }
  return me;
}

function wireTools(link: Link): void {
  hud.setTool("sound", audio.on);
  hud.onTool("sound", () => hud.setTool("sound", audio.toggle()));
  if (!link.online) return;
  const media = new Media(() => game.profile?.id ?? "", (to, data) => link.send({ t: "rtc", to, data }));
  game.media = media;
  const people = () => game.debug().others.map((o) => ({ id: o.id, name: o.name }));
  const sync = () => {
    hud.setTool("cam", media.cam);
    hud.setTool("mic", media.mic);
    link.send({ t: "media", cam: media.cam, mic: media.mic });
  };
  hud.onTool("cam", () => void media.toggle("cam", people()).then(sync));
  hud.onTool("mic", () => void media.toggle("mic", people()).then(sync));
  addEventListener("pagehide", () => media.stop());
}

async function boot(): Promise<void> {
  const { me, reached, refused } = await whoAmI();
  if (refused) {
    forgetProfile();
    showLogin();
    return;
  }
  let who = me;
  let online = reached && !!me;
  if (!who) {
    who = savedProfile();
    online = false;
    if (!who) {
      hud.cover("The Atlas cannot reach home right now. Check the connection and open the game again.");
      return;
    }
  } else {
    who = await bringHome(who);
    keepProfile(who.profile, who.seed);
  }
  const player = who;
  // inviting people needs the server, and the server's word that this player may
  hud.setAdmin(online && !!me?.admin);
  // it is his game: the cover says so, for him and for each of the people it knows by name
  const known = knownName(storyJson as Story, player.profile.name);
  if (known) document.querySelector("#cover h1")!.textContent = `${known}'s Lost Atlas`;

  hud.cover(online ? `Welcome back, ${player.profile.name}.` : `Welcome back, ${player.profile.name}. There is no connection, so you will explore on your own for now.`, () => {
    audio.unlock();
    hud.show();
    const link: Link = online
      ? openOnline((m) => game.onMessage(m), (state) => {
          if (state === "refused") {
            forgetProfile();
            game.media?.stop();
            return hud.cover(CLOSED_DOOR);
          }
          if (state === "elsewhere") {
            game.media?.stop();
            return hud.cover("You opened the game somewhere else. Press Play to bring it back here.", () => location.reload());
          }
          hud.setNet(state === "lost" ? "Lost the connection. Trying again…" : state === "full" ? "That island is full. Waiting for a spot…" : null);
        })
      : openLocal(player.profile, player.seed, pack, (m) => game.onMessage(m));
    game.link = link;
    wireTools(link);
    game.start();
    hud.uncover();
  });
}

void boot();
