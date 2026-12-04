import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { Hub } from "../shared/hub";
import { type Pack, mergePacks, validatePack } from "../shared/content";
import { type ClientMsg, type Profile, type ServerMsg, levelOf, mergeProfiles } from "../shared/protocol";
import { MAX_INVITES, Store } from "./store";

// The game's one server: it serves the built client, turns an invite link
// into a signed-in device, and runs the rooms. It listens on loopback only;
// the tunnel is the way in from outside.

const PORT = Number(process.env.WESLEY_PORT ?? 3440);
const DATA = resolve(process.env.WESLEY_DATA ?? ".data");
const WEB = resolve(process.env.WESLEY_WEB ?? "dist/web");
const CONTENT = resolve(process.env.WESLEY_CONTENT ?? "content");
const SEED = Number(process.env.WESLEY_SEED ?? 20261128);
const VERSION = process.env.WESLEY_VERSION ?? (existsSync(join(import.meta.dirname, "VERSION")) ? readFileSync(join(import.meta.dirname, "VERSION"), "utf8").trim() : "dev");
const COOKIE = "wesley_sid";

const store = new Store(DATA);

function loadPacks(): Pack {
  const packs: Pack[] = [];
  for (const f of readdirSync(CONTENT).filter((n) => n.endsWith(".json")).sort()) {
    const pack = JSON.parse(readFileSync(join(CONTENT, f), "utf8")) as Pack;
    const errs = validatePack(pack);
    // A pack that fails the gate stays out, and says so loudly.
    if (errs.length) console.error(`content: ${f} REFUSED: ${errs.slice(0, 5).join("; ")}`);
    else packs.push(pack);
  }
  if (!packs.length) throw new Error(`no valid content pack in ${CONTENT}`);
  const merged = mergePacks(packs);
  console.log(`content: ${merged.picks.length} questions, ${merged.echoes.length} echoes from ${packs.map((p) => p.id).join(", ")}`);
  return merged;
}

const hub = new Hub(SEED, loadPacks(), { save: (p) => store.saveProfile(p) }, true);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
  ".gltf": "model/gltf+json", ".glb": "model/gltf-binary", ".bin": "application/octet-stream",
};

const SECURITY: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
    "media-src 'self' blob: mediastream:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function cookieOf(req: IncomingMessage): string | undefined {
  const raw = req.headers.cookie ?? "";
  for (const part of raw.split(";")) {
    const [k, v] = part.trim().split("=");
    if (k === COOKIE) return v;
  }
  return undefined;
}

/** Who is asking: cloudflared's header counts only when cloudflared, on this box, is the peer. */
function source(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? "";
  const local = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  const cf = req.headers["cf-connecting-ip"];
  return local && typeof cf === "string" ? cf : peer;
}

const tries = new Map<string, { n: number; until: number }>();
function throttled(who: string): boolean {
  const now = Date.now();
  const t = tries.get(who);
  if (!t || t.until < now) {
    tries.set(who, { n: 1, until: now + 60_000 });
    if (tries.size > 5000) for (const [k, v] of tries) if (v.until < now) tries.delete(k);
    return false;
  }
  return ++t.n > 12;
}

// a PIN is short, so wrong ones are counted per email, whatever address they come from
const misses = new Map<string, { n: number; until: number }>();

function send(res: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8", extra: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...SECURITY, ...extra });
  res.end(body);
}

function page(title: string, text: string): string {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#16233a;color:#f4ecd8;font:18px/1.5 system-ui,sans-serif">
<main style="max-width:26rem;padding:2rem;text-align:center"><h1 style="font-size:1.6rem">${title}</h1><p>${text}</p></main>`;
}

function serveFile(req: IncomingMessage, res: ServerResponse, path: string): void {
  let file = normalize(join(WEB, path));
  if (!file.startsWith(WEB)) return send(res, 403, "no");
  // a folder with a page of its own (/concept) serves that page; its pictures are named beside
  // it, so the address must end in a slash for the browser to find them
  if (path !== "/index.html" && existsSync(file) && statSync(file).isDirectory() && existsSync(join(file, "index.html"))) {
    if (!path.endsWith("/")) {
      // built from the folder found, not from what was asked for: "//concept" must not become
      // an address on another host
      res.writeHead(302, { Location: file.slice(WEB.length).replace(/\/+$/, "") + "/" });
      return void res.end();
    }
    file = join(file, "index.html");
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(WEB, "index.html");
  if (!existsSync(file)) return send(res, 503, "The game has not been built yet.");
  // built assets carry a hash in their name; a voiced line is filed under a hash of its words
  const hashed = /\/(assets|voice)\//.test(file);
  const head = {
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
    "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
    "Accept-Ranges": "bytes",
    ...SECURITY,
  };
  // A film is asked for in pieces: an iPhone will not play one from a server that cannot send a part.
  const size = statSync(file).size;
  const part = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
  if (part && (part[1] || part[2])) {
    const start = part[1] ? Number(part[1]) : Math.max(0, size - Number(part[2]));
    const end = part[1] && part[2] ? Math.min(Number(part[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}`, ...SECURITY });
      return void res.end();
    }
    res.writeHead(206, { ...head, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) });
    if (req.method === "HEAD") return void res.end();
    return void createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, "Content-Length": String(size) });
  if (req.method === "HEAD") return void res.end();
  createReadStream(file).pipe(res);
}

/** A request from our own page, or one with no Origin at all. A header that does not parse is not ours. */
function ownOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        fail(new Error("too big"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        ok(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (e) {
        fail(e as Error);
      }
    });
    req.on("error", fail);
  });
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    const path = decodeURIComponent(url.pathname);

    if (path === "/healthz") {
      return send(res, 200, JSON.stringify({ ok: true, version: VERSION, playing: hub.population }), "application/json");
    }

    // An invite link signs this device in as the person the link was made for.
    const join_ = path.match(/^\/join\/([A-Za-z0-9_-]{10,60})$/);
    if (join_ && req.method === "GET") {
      if (throttled(source(req))) return send(res, 429, page("Slow down", "Too many tries. Wait a minute and open your link again."), "text/html; charset=utf-8");
      const inv = store.findInvite(join_[1]!);
      if (!inv) {
        console.log(`join: refused a link from ${source(req)}`);
        return send(res, 404, page("This link does not work", "It may have been turned off. Ask for a new one."), "text/html; charset=utf-8");
      }
      const secret = store.signIn(inv);
      console.log(`join: ${inv.name} signed in a device`);
      const secure = req.headers["x-forwarded-proto"] === "https" || req.headers["cf-visitor"] ? " Secure;" : "";
      res.writeHead(303, {
        Location: "/",
        "Set-Cookie": `${COOKIE}=${secret}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=31536000`,
        "Cache-Control": "no-store",
        ...SECURITY,
      });
      return void res.end();
    }

    // What went wrong in someone's browser, said by the browser itself: the only way to see a fault on
    // a device nobody here can hold. A line in the log; nothing is stored.
    if (path === "/api/oops" && req.method === "POST") {
      const who = store.playerFor(cookieOf(req));
      if (!who || !ownOrigin(req) || throttled(`oops:${who.id}`)) return send(res, 204, "");
      const body = (await readJson(req, 4000).catch(() => null)) as { what?: unknown; where?: unknown; ua?: unknown } | null;
      const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\r\n]+/g, " | ").slice(0, n);
      if (body) console.log(`oops: ${who.name}: ${clip(body.what, 300)} @ ${clip(body.where, 500)} [${clip(body.ua, 160)}]`);
      return send(res, 204, "");
    }

    if (path === "/api/me") {
      const profile = store.playerFor(cookieOf(req));
      if (!profile) return send(res, 401, JSON.stringify({ error: "invite needed" }), "application/json");
      return send(res, 200, JSON.stringify({ profile, seed: SEED, version: VERSION, admin: !!store.inviteFor(cookieOf(req))?.admin }), "application/json");
    }

    if (path === "/api/login" && req.method === "POST") {
      if (!ownOrigin(req)) return send(res, 403, JSON.stringify({ error: "wrong origin" }), "application/json");
      if (throttled(source(req))) return send(res, 429, JSON.stringify({ error: "Too many tries. Wait a minute." }), "application/json");
      const body = (await readJson(req, 2000).catch(() => null)) as { email?: unknown; pin?: unknown; remember?: unknown } | null;
      const email = typeof body?.email === "string" ? body.email.trim() : "";
      const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
      if (!email || !pin || email.length > 200 || pin.length > 40) return send(res, 400, JSON.stringify({ error: "Type your email and PIN." }), "application/json");
      const key = email.toLowerCase();
      const now = Date.now();
      const f = misses.get(key);
      if (f && f.until > now && f.n >= 5) return send(res, 429, JSON.stringify({ error: "Too many wrong PINs. Wait 15 minutes." }), "application/json");
      const inv = store.loginByEmail(email, pin);
      if (!inv) {
        const next = f && f.until > now ? { n: f.n + 1, until: f.until } : { n: 1, until: now + 15 * 60_000 };
        misses.set(key, next);
        if (misses.size > 5000) for (const [k, v] of misses) if (v.until < now) misses.delete(k);
        console.log(`login: refused ${email} from ${source(req)} (${next.n} wrong)`);
        return send(res, 401, JSON.stringify({ error: "That email and PIN don't match anyone here." }), "application/json");
      }
      misses.delete(key);
      const secret = store.signIn(inv);
      console.log(`login: ${inv.name} signed in by email`);
      const secure = req.headers["x-forwarded-proto"] === "https" || req.headers["cf-visitor"] ? " Secure;" : "";
      const maxAge = body?.remember ? " Max-Age=31536000;" : "";
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Set-Cookie": `${COOKIE}=${secret}; Path=/; HttpOnly;${secure} SameSite=Lax;${maxAge}`,
        "Cache-Control": "no-store",
        ...SECURITY,
      });
      return void res.end(JSON.stringify({ ok: true, name: inv.name }));
    }

    // A grown-up with admin rights invites people from inside the game: the link is shown as a code to
    // scan (Felix, 2026-11-28). Only a link marked admin on this box may ask, and only from our own page.
    if (path === "/api/invites" || path.startsWith("/api/invites/")) {
      const asker = store.inviteFor(cookieOf(req));
      if (!asker) return send(res, 401, "{}", "application/json");
      if (!asker.admin || !ownOrigin(req)) return send(res, 403, "{}", "application/json");
      const json = (status: number, body: unknown) => send(res, status, JSON.stringify(body), "application/json");
      const live = () => store.invites().filter((i) => !i.revoked);
      const nameOf = (v: unknown) => (typeof v === "string" ? v.replace(/[^\p{L}\p{N} '\-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16) : "");
      const full = () => json(409, { error: `There are already ${MAX_INVITES} links. Turn one off first.` });

      // one person's link: rename them, turn the link off, or turn it back on
      const one = path.match(/^\/api\/invites\/([A-Za-z0-9_-]{10,60})$/);
      if (one) {
        if (req.method !== "POST") return json(405, {});
        const inv = store.anyInvite(one[1]!);
        if (!inv) return json(404, { error: "That link is gone." });
        const body = (await readJson(req, 2000)) as { name?: unknown; off?: unknown; gone?: unknown };
        if (body?.gone === true) {
          // for good, so only what is already off, and never the link the asker came in by
          if (inv.token === asker.token) return json(400, { error: "You cannot delete your own link." });
          if (!inv.revoked) return json(400, { error: "Turn the link off first. Then it can be deleted." });
          hub.drop(inv.player); // a game still winding down would write the progress back
          store.remove(inv.token);
          console.log(`invite: ${asker.name} deleted ${inv.name}`);
          return json(200, { ok: true });
        }
        if (body?.name !== undefined) {
          const name = nameOf(body.name);
          if (!name) return json(400, { error: "A name needs at least one letter." });
          // someone playing right now is renamed in their room; anyone else, where their progress is kept
          if (!hub.rename(inv.player, name)) {
            const p = store.profile(inv.player);
            if (p) store.saveProfile({ ...p, name, updated: Date.now() });
          }
          console.log(`invite: ${asker.name} renamed ${inv.name} to ${name}`);
        }
        if (typeof body?.off === "boolean" && body.off !== inv.revoked) {
          // nobody locks themself out: the last way in to this panel would go with them
          if (body.off && inv.token === asker.token) return json(400, { error: "You cannot turn off your own link." });
          if (!body.off && live().length >= MAX_INVITES) return full();
          store.setOff(inv.token, body.off);
          console.log(`invite: ${asker.name} turned ${inv.name}'s link ${body.off ? "off" : "back on"}`);
        }
        return json(200, { ok: true });
      }

      if (req.method === "POST") {
        const name = nameOf(((await readJson(req, 2000)) as { name?: unknown })?.name);
        if (!name) return json(400, { error: "Type the name of the person you are inviting." });
        if (live().length >= MAX_INVITES) return full();
        const inv = store.invite(name);
        console.log(`invite: ${asker.name} invited ${inv.name}`);
        return json(200, { name: inv.name, token: inv.token });
      }
      if (req.method !== "GET") return json(405, {});
      return json(200, {
        people: store.invites().map((i) => {
          const p = hub.profileOf(i.player) ?? store.profile(i.player);
          return {
            name: p?.name ?? i.name, token: i.token, admin: !!i.admin, off: i.revoked, you: i.token === asker.token,
            pages: p ? Object.keys(p.pages).length : 0, level: levelOf(p?.xp ?? 0),
          };
        }),
      });
    }

    // Progress made with no connection comes home here and is merged, never overwritten.
    if (path === "/api/profile" && req.method === "POST") {
      const mine = store.playerFor(cookieOf(req));
      if (!mine) return send(res, 401, "{}", "application/json");
      if (!ownOrigin(req)) return send(res, 403, "{}", "application/json");
      const theirs = (await readJson(req, 200_000)) as Profile;
      if (!theirs || typeof theirs !== "object" || typeof theirs.pages !== "object" || typeof theirs.mastery !== "object") {
        return send(res, 400, "{}", "application/json");
      }
      const merged = mergeProfiles(mine, { ...mine, ...theirs, id: mine.id, name: mine.name, hue: mine.hue });
      merged.id = mine.id;
      store.saveProfile(merged);
      return send(res, 200, JSON.stringify({ profile: merged }), "application/json");
    }

    if (path.startsWith("/api/") || path.startsWith("/ws")) return send(res, 404, "not found");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "no");
    serveFile(req, res, path === "/" ? "/index.html" : path);
  } catch (e) {
    console.error("request failed:", (e as Error).message);
    if (!res.headersSent) send(res, 500, "Something went wrong.");
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

server.on("upgrade", (req, socket, head) => {
  // Anyone on the internet can send this request, so nothing in it may throw.
  const refuse = () => {
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
  };
  try {
    const path = (req.url ?? "").split("?")[0];
    const secret = cookieOf(req);
    const profile = path === "/ws" && ownOrigin(req) ? store.playerFor(secret) : null;
    if (!profile || !secret) return refuse();
    wss.handleUpgrade(req, socket, head, (ws) => play(ws, profile, secret));
  } catch (e) {
    console.error("upgrade failed:", (e as Error).message);
    refuse();
  }
});

function play(ws: WebSocket, profile: Profile, secret: string): void {
  const out = (msg: ServerMsg) => {
    if (ws.readyState !== ws.OPEN) return;
    // A picture of a friend's activity is the first thing to go when this connection is behind: it is
    // out of date in a fifth of a second anyway, and it must never crowd out the game's own messages.
    if (msg.t === "show" && msg.frame !== null && ws.bufferedAmount > 48_000) return;
    if (ws.bufferedAmount < 1_000_000) ws.send(JSON.stringify(msg));
  };
  const bye = (why: "elsewhere" | "revoked") => {
    out({ t: "bye", why });
    ws.close(why === "revoked" ? 4001 : 4000, why);
  };
  const session = hub.connect(profile, out, () => bye("elsewhere"));
  if (!session) return ws.close(1013, "full");
  console.log(`play: ${profile.name} is in (${hub.population} playing)`);
  let budget = 120;
  const refill = setInterval(() => (budget = 120), 1000);
  ws.on("message", (data) => {
    if (--budget < 0) return;
    try {
      const msg = JSON.parse(String(data)) as ClientMsg;
      if (msg && typeof msg.t === "string") session.handle(msg);
    } catch (e) {
      console.error(`play: a message from ${profile.name} was dropped: ${(e as Error).message}`);
    }
  });
  // A connection that stops answering is closed, and a revoked link ends the game it started.
  let answered = true;
  ws.on("pong", () => (answered = true));
  const watch = setInterval(() => {
    if (!store.stillWelcome(secret)) return bye("revoked");
    if (!answered) return ws.terminate();
    answered = false;
    if (ws.readyState === ws.OPEN) ws.ping();
  }, 15_000);
  ws.on("close", () => {
    clearInterval(refill);
    clearInterval(watch);
    session.close();
    console.log(`play: ${profile.name} left (${hub.population} playing)`);
  });
  ws.on("error", () => ws.close());
}

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  hub.tick(Math.min(0.2, (now - last) / 1000));
  last = now;
}, 50);

server.listen(PORT, "127.0.0.1", () => console.log(`wesley ${VERSION} on http://127.0.0.1:${PORT}  data ${DATA}`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    wss.clients.forEach((c) => c.close(1001, "restarting"));
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}
