import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { stage } from "./stage.mjs";

// The proof: a throwaway copy of the game, played through a real (muted)
// browser the way a person plays it. Signs in by invite link, fights through a
// level of the Deep room by room, opens every kind of lock, beats the Warden,
// answers the keeper's question, takes the stairs, meets a second player, chats, turns a camera on, plays with no connection, and is
// locked out when the link is revoked. Exit 0 only if every step held.
//
//   npm run proof              # everything
//   npm run proof -- shots     # also keep screenshots in ./proof-shots

const shots = process.argv.includes("shots");
if (shots) mkdirSync("proof-shots", { recursive: true });
const results = [];
const began = Date.now();
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "pass" : "FAIL"}  ${String(Math.round((Date.now() - began) / 1000)).padStart(3)}s  ${name}${detail ? `  (${detail})` : ""}`);
};

const s = await stage();
const browser = await launch();
const deadline = setTimeout(() => {
  console.log("FAIL  the proof ran out of time");
  process.exit(1);
}, 560_000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Walk the body along a route in steps the room accepts, going around sites that are not the destination.
 * It stands still for a moment at the end of the route, long enough for the room to see where it stopped.
 */
const route = (page, points, into = -1) => page.evaluate(async ([points, into]) => {
  const g = window.__wesley;
  for (const [x, z] of points) {
    let best = Infinity, stuck = 0;
    for (let i = 0; i < 400; i++) {
      const dx = x - g.me.x, dz = z - g.me.z, d = Math.hypot(dx, dz);
      if (d < 0.15) break;
      // a pillar or a wall may stand exactly where he was sent: close is close enough
      stuck = d < best - 0.05 ? 0 : stuck + 1;
      best = Math.min(best, d);
      if (stuck >= 3) break;
      const step = Math.min(d, 5);
      let nx = g.me.x + (dx / d) * step, nz = g.me.z + (dz / d) * step;
      for (const site of g.debug().sites) {
        if (site.index === into) continue;
        const ox = nx - site.x, oz = nz - site.z, od = Math.hypot(ox, oz);
        // standing inside it already (he just finished there): walk out, do not leap to its edge
        if (od < 15.5 && Math.hypot(g.me.x - site.x, g.me.z - site.z) >= 15.4) {
          // slide around its edge, on whichever side leads toward where he is going
          let tx = -oz / od, tz = ox / od;
          if (tx * (x - nx) + tz * (z - nz) < 0) { tx = -tx; tz = -tz; }
          nx = site.x + (ox / od) * 15.6 + tx * 4;
          nz = site.z + (oz / od) * 15.6 + tz * 4;
        }
      }
      g.me.x = nx; g.me.z = nz;
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  await new Promise((r) => setTimeout(r, 170));
}, [points, into]);
const walk = (page, x, z, into = -1) => route(page, [[x, z]], into);
/**
 * The way from where he stands to a spot, round the walls: corners to walk to in turn. The level is a road of
 * rooms, so a straight line from one end of it to the other runs into stone. Found over the level's own map
 * of where one can stand, keeping a square clear of the walls where it can.
 */
const wayTo = (page, x, z) => page.evaluate(([x, z]) => {
  const g = window.__wesley, w = g.world, { res, cell, size, heights } = w;
  // (the map's squares are centred on its lines, as shared/world.ts heightAt reads them)
  const at = (px, pz) => [Math.max(0, Math.min(res - 1, Math.round((px + size / 2) / cell))), Math.max(0, Math.min(res - 1, Math.round((pz + size / 2) / cell)))];
  const floor = (i, j) => i >= 0 && j >= 0 && i < res && j < res && heights[j * res + i] > 0;
  const roomy = (i, j) => floor(i, j) && floor(i + 1, j) && floor(i - 1, j) && floor(i, j + 1) && floor(i, j - 1);
  const [si, sj] = at(g.me.x, g.me.z), [ti, tj] = at(x, z);
  for (const ok of [roomy, floor]) {
    const came = new Int32Array(res * res).fill(-1), queue = [sj * res + si];
    came[queue[0]] = queue[0];
    for (let q = 0; q < queue.length && came[tj * res + ti] === -1; q++) {
      const k = queue[q], i = k % res, j = (k - i) / res;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = (j + dj) * res + i + di;
        // the square he is going to is taken as it is: a lock's own ground may be tight
        if (!floor(i + di, j + dj) || came[n] !== -1 || (!ok(i + di, j + dj) && n !== tj * res + ti)) continue;
        came[n] = k;
        queue.push(n);
      }
    }
    if (came[tj * res + ti] === -1) continue;
    const squares = [];
    for (let k = tj * res + ti; k !== sj * res + si; k = came[k]) squares.push(k);
    squares.reverse();
    const pts = squares.filter((_, n) => n % 2 === 1).map((k) => [(k % res) * cell - size / 2, Math.floor(k / res) * cell - size / 2]);
    pts.push([x, z]);
    return pts;
  }
  return [[x, z]];
}, [x, z]);

const face = (page, x, z) => page.evaluate(([x, z]) => { const g = window.__wesley; g.me.yaw = Math.atan2(x - g.me.x, z - g.me.z); }, [x, z]);
const dbg = (page) => page.evaluate(() => window.__wesley.debug());
const site = async (page, kind, nth = 0) => (await dbg(page)).sites.filter((x) => x.kind === kind)[nth];
const until = async (page, fn, arg, timeout = 8000) => {
  try {
    await page.waitForFunction(fn, arg, { timeout });
    return true;
  } catch {
    return false;
  }
};
const shot = async (page, name) => shots && page.screenshot({ path: `proof-shots/${name}.png` });
const swing = async (page) => { await sleep(280); await page.keyboard.press("Space"); await sleep(90); };
const shoot = async (page) => { await page.keyboard.down("k"); await sleep(420); await page.keyboard.up("k"); await sleep(700); };
/**
 * Sit through Bento's lesson the way a child would: hear each line out, then do the turn at the end by
 * tapping the picture. Returns what was on the screen along the way, or null if no lesson came up.
 */
/** The cut scene when a lock opens: let it play a moment, then go on, as he would. Does nothing if none is playing. */
const passCine = async (page) => {
  // (a film that has just run clean takes a few seconds to hand over, so this waits a while for it)
  for (let i = 0; i < 80; i++) {
    const at = await page.evaluate(() => ({ cine: window.__wesley.debug().cine, lesson: window.__wesley.debug().lesson, card: !document.getElementById("pagecard").hidden }));
    if (at.lesson || at.card) return false;
    if (at.cine) {
      await sleep(1300);
      await page.keyboard.press("Enter");
      await until(page, () => !window.__wesley.debug().cine, null, 3000);
      return true;
    }
    await sleep(100);
  }
  return false;
};

const passLesson = async (page) => {
  await passCine(page);
  if (!(await until(page, () => window.__wesley.debug().lesson, null, 4000))) return null;
  const seen = { title: await page.textContent("#lesson-title"), first: await page.textContent("#lesson-text"), held: false, stamp: "" };
  for (let i = 0; i < 6; i++) {
    const d = await page.evaluate(() => window.__lesson?.debug());
    if (!d || d.turn) break;
    await page.click("#lesson-next");
    await sleep(160);
  }
  // his turn: there is no way on but to do it
  seen.held = await page.isHidden("#lesson-next");
  const box = await page.locator("#lesson-canvas").boundingBox();
  for (let i = 0; i < 24; i++) {
    const d = await page.evaluate(() => window.__lesson?.debug());
    if (!d || d.won) break;
    if (d.hint) await page.mouse.click(box.x + d.hint.x * box.width, box.y + d.hint.y * box.height);
    await sleep(140);
  }
  if (await until(page, () => window.__lesson?.debug()?.won, null, 3000)) seen.stamp = await page.textContent("#lesson-stamp");
  return seen;
};
const endLesson = async (page) => { await page.click("#lesson-next"); await sleep(200); };

const dismissPage = async (page) => {
  await passCine(page);
  const ok = await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  if (ok) { await sleep(250); await page.keyboard.press("Enter"); }
  return ok;
};

async function enter(ctx, link) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && page.errors.push(m.text()));
  await page.goto(link);
  await page.waitForSelector("#cover-play:not([hidden])", { timeout: 15000 });
  await page.click("#cover-play");
  await page.waitForFunction(() => window.__wesley?.debug().world, null, { timeout: 20000 });
  // The opening film, where this browser can play it: watch a moment of it, then go on. (The plain
  // Chromium the proof runs in has no decoder for it and goes straight on, as any such browser does.)
  await sleep(500);
  page.film = await page.evaluate(() => window.__wesley.debug().film);
  if (page.film.active) {
    await sleep(1800);
    page.film = await page.evaluate(() => window.__wesley.debug().film);
    await page.keyboard.press("Enter");
    await sleep(200);
  }
  return page;
}

try {
  // ---- nobody gets in without a link ----
  const stranger = await browser.newContext({ viewport: { width: 1024, height: 700 } });
  const sp = await stranger.newPage();
  await sp.goto(s.url);
  await sp.waitForFunction(() => /invite link/.test(document.getElementById("cover-text").textContent), null, { timeout: 10000 }).catch(() => {});
  check("a visitor without a link sees only the closed door", /invite link/.test(await sp.textContent("#cover-text")) && (await sp.isHidden("#cover-play")));
  await stranger.close();

  // ---- a hostile knock on the socket does not bring the house down ----
  const knock = await fetch(`${s.url}/ws`, { headers: { Connection: "Upgrade", Upgrade: "websocket", Origin: "null", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version": "13" } }).then((r) => r.status).catch(() => 0);
  const alive = await fetch(`${s.url}/healthz`).then((r) => r.ok).catch(() => false);
  check("a malformed socket request is refused and the server stays up", alive && knock !== 101, `status ${knock}`);

  // ---- the opening film, made in Blender, is served the way a phone asks for one: in pieces ----
  {
    const whole = await fetch(`${s.url}/film/opening.mp4`, { method: "HEAD" });
    const piece = await fetch(`${s.url}/film/opening.mp4`, { headers: { Range: "bytes=0-99" } });
    const got = (await piece.arrayBuffer()).byteLength;
    check("the opening film is there, and the server will send a part of it when asked", whole.status === 200 && whole.headers.get("content-type") === "video/mp4" && Number(whole.headers.get("content-length")) > 200_000 && piece.status === 206 && got === 100 && /^bytes 0-99\//.test(piece.headers.get("content-range") ?? ""), `${whole.headers.get("content-length")} bytes; a part: ${piece.status}, ${got} bytes`);
  }

  // ---- Rustwater's workbench: a scene made in Blender, drawn by the game, that hands itself to him ----
  {
    const rw = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const rp = await rw.newPage();
    const faults = [];
    rp.on("pageerror", (e) => faults.push(String(e)));
    rp.on("console", (m) => { if (m.type() === "error") faults.push(m.text()); });
    await rp.goto(`${s.url}/rustwater/?play`);
    const up = await until(rp, () => window.__rustwater && window.__rustwater.state().phase === "play", null, 20000);
    check("Rustwater's workbench loads from the scene Blender wrote, paintings and all", up && faults.length === 0, faults.join("; ").slice(0, 200));
    if (up) {
      await sleep(1600); // the black bars slide away
      const at = await rp.evaluate(() => window.__rustwater.state().small);
      const r = 40;
      await rp.mouse.move(at.x + r, at.y);
      await rp.mouse.down();
      for (let k = 0; k <= 124; k++) await rp.mouse.move(at.x + r * Math.cos((k / 40) * 2 * Math.PI), at.y + r * Math.sin((k / 40) * 2 * Math.PI));
      await rp.mouse.up();
      const lifted = await until(rp, () => window.__rustwater.state().phase === "done", null, 8000);
      const st = await rp.evaluate(() => window.__rustwater.state());
      check("three turns of the small gear bring the chalk marks together, and the wrench lifts", lifted && st.wrench > 0.08, `turned ${(st.turned / (2 * Math.PI)).toFixed(2)} times, wrench up ${st.wrench.toFixed(2)}`);
    }
    await rw.close();
  }

  // ---- Rustwater's yard: the game as it is played, a painting seen from above with a boy walking in it ----
  {
    const yc = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const yp = await yc.newPage();
    const faults = [];
    yp.on("pageerror", (e) => faults.push(String(e)));
    yp.on("console", (m) => { if (m.type() === "error") faults.push(m.text()); });
    await yp.goto(`${s.url}/rustwater/yard/?free`); // only the places, with no story on top
    const up = await until(yp, () => window.__yard && document.body.classList.contains("ready"), null, 20000);
    check("Rustwater's yard opens: one painting, and a boy standing in it", up && faults.length === 0, faults.join("; ").slice(0, 200));
    if (up) {
      // he is walked with the keyboard: hold the keys that point at a spot until he is there
      const steer = async (x, y, ms = 9000) => {
        const want = { ArrowLeft: false, ArrowRight: false, ArrowUp: false, ArrowDown: false };
        for (const stop = Date.now() + ms; Date.now() < stop; ) {
          // (the last few steps to a doorway are taken as the page changes under him: that is arriving)
          const at = await yp.evaluate(() => window.__yard?.state()).catch(() => null);
          if (!at || at.leaving) {
            for (const k of Object.keys(want)) if (want[k]) await yp.keyboard.up(k); // or the keys stay down on the next page
            return true;
          }
          const dx = x - at.x, dy = y - at.y;
          const now = { ArrowLeft: dx < -14, ArrowRight: dx > 14, ArrowUp: dy < -14, ArrowDown: dy > 14 };
          for (const k of Object.keys(now)) if (now[k] !== want[k]) await (now[k] ? yp.keyboard.down(k) : yp.keyboard.up(k));
          Object.assign(want, now);
          if (!Object.values(now).some(Boolean)) return true;
          await sleep(60);
        }
        for (const k of Object.keys(want)) if (want[k]) await yp.keyboard.up(k);
        return false;
      };
      const K = 1792 / 1400; // spots are read off a copy of the painting 1400 dots wide
      const from = await yp.evaluate(() => window.__yard.state());
      await yp.mouse.click(300, 300); // a tap is not a way to move him any more
      await sleep(600);
      const still = await yp.evaluate(() => window.__yard.state());
      await yp.keyboard.down("ArrowRight");
      await sleep(900);
      await yp.keyboard.up("ArrowRight");
      const st = await yp.evaluate(() => { const s = window.__yard.state(); return { ...s, ok: window.__yard.standable(s.x, s.y) }; });
      check("the keyboard walks him: the right arrow takes him to the right, and he stays on the ground the painting shows", !still.touched && st.touched && st.x - from.x > 50 && st.ok, `${(st.x - from.x).toFixed(0)} dots to the right`);
      // out under the old highway: another painting, seen from above like this one
      await steer(700 * K, 470 * K);
      await steer(560 * K, 300 * K);
      await steer(438 * K, 150 * K, 6000);
      const out = await until(yp, () => window.__yard.state().place === "road" && !window.__yard.state().busy, null, 8000);
      const onRoad = await yp.evaluate(() => { const s = window.__yard.state(); return { ...s, ok: window.__yard.standable(s.x, s.y) }; });
      check("walking under the old highway leads to the road, another painting seen from above", out && onRoad.ok, `in the ${onRoad.place}`);
      // and back: the spot he arrives on does not send him straight back, he has to walk onto it
      await sleep(1200);
      const stayed = (await yp.evaluate(() => window.__yard.state())).place === "road";
      await steer(668 * K, 762 * K, 6000);
      const home = await until(yp, () => window.__yard.state().place === "yard" && !window.__yard.state().busy, null, 8000);
      check("he stays on the road until he walks back down it, and then he is in the yard again", stayed && home);
      // round the buggy to the workshop: across the yard and into the doorway
      const door = (await yp.evaluate(() => window.__yard.doors())).find((d) => d.to === "/rustwater/");
      await steer(700 * K, 330 * K);
      await steer(1050, 345);
      await steer(door.x, 340);
      await steer(door.x, door.y, 6000);
      const through = await yp.waitForURL((u) => u.pathname === "/rustwater/", { timeout: 15000 }).then(() => true, () => false);
      check("walking into the workshop doorway opens the nearer view, the bench", through);
      if (through) {
        await yp.click("#back");
        const back = await until(yp, () => window.__yard && window.__yard.state().place === "yard" && !window.__yard.state().busy, null, 15000);
        await sleep(1500);
        const outside = await yp.evaluate(() => window.__yard.state());
        // (on ground, and able to walk off it: on 11-29 this spot was inside the car's outline and he could not move)
        const onGround = await yp.evaluate(() => { const s = window.__yard.state(); return window.__yard.standable(s.x, s.y); });
        for (let k = 0; k < 14 && !(await yp.evaluate(() => document.getElementById("film").hidden)); k++) { await yp.keyboard.press("Space"); await sleep(120); }
        await yp.keyboard.down("ArrowLeft");
        await sleep(900);
        await yp.keyboard.up("ArrowLeft");
        const moved = await yp.evaluate(() => window.__yard.state());
        check("and its way back puts him outside that door, on ground he can walk off", back && !outside.leaving && onGround && Math.hypot(outside.x - 942 * K, outside.y - 268 * K) < 60 && outside.x - moved.x > 60, `at ${outside.x.toFixed(0)}, ${outside.y.toFixed(0)}, then ${(outside.x - moved.x).toFixed(0)} dots to the left`);
      }
    }
    await yc.close();
  }

  // ---- Rustwater, chapter one: a film, things to do in the yard, and a fight charged in the Quiet ----
  {
    const cc = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const cp = await cc.newPage();
    const faults = [];
    cp.on("pageerror", (e) => faults.push(String(e)));
    cp.on("console", (m) => { if (m.type() === "error") faults.push(m.text()); });
    await cp.goto(`${s.url}/rustwater/yard/?restart`);
    const begun = await until(cp, () => !document.getElementById("film").hidden && /lift a stone/.test(document.getElementById("film-line").textContent), null, 20000);
    check("chapter one opens on the bedtime story: a painting, and its first line under it", begun && faults.length === 0, faults.join("; ").slice(0, 200));
    for (let k = 0; k < 14 && !(await cp.evaluate(() => document.getElementById("film").hidden)); k++) { await cp.keyboard.press("Space"); await sleep(120); }
    const told = await until(cp, () => /Find three parts/.test(document.getElementById("goal").textContent) && !document.getElementById("talk").hidden, null, 8000);
    const who = await cp.evaluate(() => document.getElementById("talk-who").textContent);
    check("when the film ends he is in the yard, told what to look for by his uncle", told && who === "Uncle" && (await cp.evaluate(() => window.__story.step())) === 1);
    // a part lies at the top of the scrap ramp: walk onto it and it is his
    const K = 1792 / 1400;
    const go = async (x, y, ms = 9000) => {
      const want = { ArrowLeft: false, ArrowRight: false, ArrowUp: false, ArrowDown: false };
      for (const stop = Date.now() + ms; Date.now() < stop; ) {
        const at = await cp.evaluate(() => window.__yard.state());
        const now = { ArrowLeft: x - at.x < -14, ArrowRight: x - at.x > 14, ArrowUp: y - at.y < -14, ArrowDown: y - at.y > 14 };
        for (const k of Object.keys(now)) if (now[k] !== want[k]) await (now[k] ? cp.keyboard.down(k) : cp.keyboard.up(k));
        Object.assign(want, now);
        if (!Object.values(now).some(Boolean)) break;
        await sleep(60);
      }
      for (const k of Object.keys(want)) if (want[k]) await cp.keyboard.up(k);
    };
    await go(500 * K, 660 * K);
    await go(500 * K, 700 * K, 3000);
    check("walking onto a part he was sent for picks it up, and the count goes on", await until(cp, () => /1 of 3/.test(document.getElementById("goal").textContent), null, 5000));
    // the fight: his turn, the world stops, and the bigger pile taken each time brings the Echo down
    await cp.goto(`${s.url}/rustwater/yard/?step=8`);
    const up = await until(cp, () => window.__fight && !document.getElementById("fight").hidden, null, 20000);
    let quiets = 0, most = 0;
    for (let k = 0; up && k < 500; k++) {
      const f = await cp.evaluate(() => { const f = window.__fight.state(); if (f.phase === "quiet") window.__fight.take(window.__fight.bigger()); return { ...f, gone: document.getElementById("fight").hidden, hand: !document.getElementById("fight-hand").hidden }; });
      if (f.gone) break;
      if (f.hand) { await cp.keyboard.press("Space"); quiets++; }
      most = Math.max(most, f.got);
      await sleep(240);
    }
    const won = await until(cp, () => document.getElementById("fight").hidden && window.__story.step() === 9, null, 8000);
    check("the first Echo is beaten in the Quiet: his turn stops the world, and the bigger pile taken over and over is what he throws", up && won && most >= 5 && faults.length === 0, `${quiets} turns, ${most} stones at best in one`);
    check("and the chapter ends on its last film", await until(cp, () => !document.getElementById("film").hidden, null, 6000));
    await cc.close();
  }

  // ---- the same road with no painting in it, drawn by the page: kept beside the painted one to compare ----
  {
    const dc = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const dp = await dc.newPage();
    const faults = [];
    dp.on("pageerror", (e) => faults.push(String(e)));
    dp.on("console", (m) => { if (m.type() === "error") faults.push(m.text()); });
    await dp.goto(`${s.url}/rustwater/drawn/`);
    const up = await until(dp, () => window.__drawn && window.__drawn.state().walked > 0.5, null, 20000);
    const from = up ? await dp.evaluate(() => window.__drawn.state()) : null;
    if (up) {
      await dp.keyboard.down("ArrowRight");
      await sleep(1500);
      await dp.keyboard.up("ArrowRight");
    }
    const to = up ? await dp.evaluate(() => window.__drawn.state()) : null;
    check("the road drawn by the program, with no painting in it, draws and is walked with the same keys", up && faults.length === 0 && to.x - from.x > 2, up ? `${(to.x - from.x).toFixed(1)} m to the right, ${to.strokes} strokes` : faults.join("; ").slice(0, 200));
    await dc.close();
  }

  // ---- the Reach at its height, built in Blender as a model: turned in the hand, and walked ----
  {
    const rc = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const rp = await rc.newPage();
    const faults = [];
    rp.on("pageerror", (e) => faults.push(String(e)));
    rp.on("console", (m) => { if (m.type() === "error") faults.push(m.text()); });
    await rp.goto(`${s.url}/rustwater/reach/?turn`);
    const up = await until(rp, () => window.__reach && window.__reach.state().ready, null, 40000);
    const st = up ? await rp.evaluate(() => window.__reach.state()) : null;
    if (up) {
      await rp.mouse.move(500, 300);
      await rp.mouse.down();
      await rp.mouse.move(380, 280, { steps: 6 });
      await rp.mouse.up();
    }
    const held = up ? await rp.evaluate(() => window.__reach.state()) : null;
    check("the model of the Reach loads, turns by itself, and stops turning when someone takes hold of it", up && faults.length === 0 && st.pieces > 500 && st.turning && !held.turning, up ? `${st.pieces} pieces, drawn in ${st.draws} goes` : faults.join("; ").slice(0, 200));
    await rp.goto(`${s.url}/rustwater/reach/`);
    const in_ = await until(rp, () => window.__reach && window.__reach.state().ready, null, 40000);
    const from = in_ ? await rp.evaluate(() => window.__reach.state()) : null;
    if (in_) {
      await rp.keyboard.down("ArrowUp");
      await sleep(1500);
      await rp.keyboard.up("ArrowUp");
    }
    const to = in_ ? await rp.evaluate(() => window.__reach.state()) : null;
    check("he stands in the city, drawn in ink and paint, and the keys walk him through it on its ground", in_ && faults.length === 0 && from.drawn && from.onGround && to.onGround && to.y - from.y > 5, in_ ? `${(to.y - from.y).toFixed(0)} m north` : faults.join("; ").slice(0, 200));
    if (in_) {
      await rp.keyboard.down(" ");
      await sleep(2200);
    }
    const looking = in_ ? await rp.evaluate(() => window.__reach.state()) : null;
    if (in_) await rp.keyboard.up(" ");
    check("holding Space draws the eye back so the spires stand over him", in_ && looking.wide > 0.8);
    // the same city followed from behind and drawn as an ink painting on paper: a first test of another look
    await rp.goto(`${s.url}/rustwater/reach/?sumi`);
    const inked = await until(rp, () => window.__reach && window.__reach.state().ready && window.__reach.state().sumi, null, 40000);
    if (inked) {
      await rp.keyboard.down("ArrowUp");
      await sleep(1200);
      await rp.keyboard.up("ArrowUp");
    }
    const far = inked ? await rp.evaluate(() => window.__reach.state().walked) : 0;
    check("the city can also be walked from behind him, drawn as an ink painting", inked && faults.length === 0 && far > 3, `${far.toFixed(0)} m walked`);
    await rc.close();
  }

  // ---- the story has voices, made ahead of time ----
  const story = JSON.parse((await import("node:fs")).readFileSync("content/story.json", "utf8"));
  const key = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, "0") + text.length.toString(16); };
  // a line with his name in it has a voice for him, and one for a guest the story does not know
  const hello = story.chapters[0].arrive[0];
  const heard = await Promise.all([hello.replaceAll("{name}", "Wesley"), hello.replaceAll("{name}", story.friend), story.garage.bought, story.chapters[0].beats[0], story.chapters[0].warden.taunt].map((t) => fetch(`${s.url}/voice/${key(t)}.mp3`).then((r) => r.status === 200 && r.headers.get("content-type") === "audio/mpeg")));
  const music = await fetch(`${s.url}/music/explore.mp3`).then((r) => r.status);
  check("the keeper, the spark and the voice in the fog each have a voice, and there is music", heard.every(Boolean) && music === 200);

  // ---- Wesley signs in and meets Quill ----
  const wes = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shots ? 2 : 1 });
  const wesLink = s.invite("Wesley");
  // seven coins in his pocket: one for the minivan and six for the Tesla, the prices he asked for
  const fs = await import("node:fs");
  for (const f of fs.readdirSync(`${s.data}/players`)) {
    const file = `${s.data}/players/${f}`;
    const p = JSON.parse(fs.readFileSync(file, "utf8"));
    if (p.name === "Wesley") fs.writeFileSync(file, JSON.stringify({ ...p, coins: 7 }));
  }
  const page = await enter(wes, wesLink);
  check("the cover is his: it carries his name", (await page.textContent("#cover h1")) === "Wesley's Lost Atlas");
  check("an invite link signs a device in and the first level of the Deep appears", (await dbg(page)).world.name === "The Gray Cellars");
  {
    // how the world is drawn is earned: at level one it is a pencil sketch, and a redraw he has won is a look the game can show
    const first = (await dbg(page)).redraw;
    check("a new player's Deep is drawn in pencil: the first of the redraws, with no leaves grown yet", first.tier === 0 && first.name === "Pencil" && !first.strokes, `${first.name}`);
  }
  check("Bento tells the story on a first visit", await until(page, () => window.__wesley.debug().talking));
  check("and calls him by his name", /^There you are, Wesley\./.test(await page.textContent("#dialog-text")));
  await sleep(600);
  await shot(page, "1-quill");
  // one press for each thing Bento says, and not one more (a stray Enter opens the chat box)
  for (let i = 0; i < 8 && (await dbg(page)).talking; i++) { await page.keyboard.press("Enter"); await sleep(180); }
  check("the story closes after its last line", !(await dbg(page)).talking);
  await sleep(3400);
  await shot(page, "2-village");

  // ---- the garage: the cars he asked for, at the prices he asked for ----
  {
    const g = (await dbg(page)).garage;
    await walk(page, g.x + 1.5, g.z);
    check("the garage by the camp fire offers itself", await until(page, () => document.getElementById("act").dataset.label === "Open the garage" && !document.getElementById("act").hidden));
    await page.keyboard.press("e");
    await until(page, () => window.__wesley.debug().talking);
    const menu = await page.$$eval("#dialog-choices button", (bs) => bs.map((b) => b.textContent));
    check("it sells a blue minivan for 1 coin, a red Tesla for 6, a Cybertruck for 100 and a racer for 1,000", /Blue Minivan · 1 coin /.test(menu[0]) && /Red Tesla · 6 coins/.test(menu[1]) && /Cybertruck · 100 coins/.test(menu[2]) && /Golden Racer · 1,000 coins/.test(menu[3]), menu.join(" | "));
    await page.keyboard.press("3");
    await sleep(500);
    check("a car he cannot pay for stays in the garage, and he is told how much more it takes", (await dbg(page)).profile.cars.length === 0 && /You need 93 more/.test(await page.textContent("#say")));
    await page.keyboard.press("1");
    await until(page, () => window.__wesley.debug().profile.cars.length === 1);
    await sleep(300);
    await shot(page, "2b-bought");
    await page.keyboard.press("e");
    await until(page, () => window.__wesley.debug().talking);
    await page.keyboard.press("2");
    check("seven coins buy the minivan and the Tesla", await until(page, () => { const p = window.__wesley.debug().profile; return p.cars.join() === "minivan,tesla" && p.coins === 0 && p.car === "tesla"; }));
    await sleep(300);
    await page.keyboard.press("c");
    check("the car button puts him in the driver's seat", await until(page, () => window.__wesley.debug().me.car === "tesla"));
    const from = (await dbg(page)).me;
    await page.keyboard.down("d");
    await sleep(900);
    const to = (await dbg(page)).me;
    await page.keyboard.up("d");
    const went = Math.hypot(to.x - from.x, to.z - from.z);
    await shot(page, "2c-driving");
    check("the Tesla is faster than walking, and driving uses the battery", went > 6.8 * 0.9 * 1.05 && to.charge < 1, `${went.toFixed(1)} in 0.9s, battery ${to.charge}`);
    await page.keyboard.press("c");
    check("the same button lets him out", await until(page, () => window.__wesley.debug().me.car === ""));
    // back to where the road starts, so the rest of the walk is the one a new player takes
    const home = (await dbg(page)).world.spawn;
    await walk(page, home.x + 1, home.z + 4.5);
  }

  // A room is fought clear before its lock is worked: nobody can think with Murks on them.
  const clearRoom = async (c) => {
    let quiet = 0;
    for (let i = 0; i < 90; i++) {
      const d = await dbg(page);
      const near = d.foes.filter((f) => f.st !== 5 && Math.abs(f.x - c.x) <= 17 && Math.abs(f.z - c.z) <= 17)
        .sort((a, b) => Math.hypot(a.x - d.me.x, a.z - d.me.z) - Math.hypot(b.x - d.me.x, b.z - d.me.z))[0];
      if (!near) {
        // a straggler from the corridor may still be on its way in: the room is clear when it stays clear
        if (quiet++ >= 2) return true;
        await sleep(600);
        continue;
      }
      quiet = 0;
      if (process.env.PROOF_TRACE) console.log(`  clear ${i}: ${near.kind} hp${near.hp} st${near.st} at ${near.x.toFixed(0)},${near.z.toFixed(0)}; me ${d.me.x.toFixed(0)},${d.me.z.toFixed(0)} hp${d.me.hp} talking=${d.talking}`);
      if (Math.hypot(near.x - d.me.x, near.z - d.me.z) > 2.2) await walk(page, near.x + 0.9, near.z + 0.9, c.index);
      await face(page, near.x, near.z);
      await swing(page);
    }
    return false;
  };
  const door = async (st) => (await dbg(page)).world.doors.find((x) => x.site === st.index);
  // Something may wander in while he works, and the lock goes back to sleep: fight it, then return to the spot.
  const settle = async (c, x, z) => {
    const d = await dbg(page);
    if (!d.foes.some((f) => f.st !== 5 && Math.abs(f.x - c.x) <= 17 && Math.abs(f.z - c.z) <= 17)) return;
    await clearRoom(c);
    await walk(page, x, z, c.index);
  };
  // After a fight he may be anywhere in the room. Go out to the edge of the mechanism's floor and around it,
  // never across: a straight line would step on stones he does not mean to step on.
  const around = async (c, tx, tz) => {
    const me = (await dbg(page)).me;
    const R = 12.4;
    let a = Math.atan2(me.z - c.z, me.x - c.x);
    const goal = Math.atan2(tz - c.z, tx - c.x);
    const turn = ((goal - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(turn) / 0.35));
    const points = [[c.x + Math.cos(a) * R, c.z + Math.sin(a) * R]];
    for (let k = 0; k < n; k++) {
      a += turn / n;
      points.push([c.x + Math.cos(a) * R, c.z + Math.sin(a) * R]);
    }
    points.push([tx, tz]);
    await route(page, points, c.index);
  };

  // ---- the ratchet door: equal jumps, with not a sum in sight ----
  let st = await site(page, "ratchet");
  await walk(page, st.x + 10, st.z + 12, st.index);
  check("the room is full of things that come for him", (await dbg(page)).foes.filter((f) => f.st !== 5 && Math.abs(f.x - st.x) <= 17 && Math.abs(f.z - st.z) <= 17).length >= 4);
  await shot(page, "3-a-room-to-clear");
  // the banner and the needle are drawn on the next frame after he steps in, so give them one
  const asleep = await until(page, () => /The lock sleeps while anything in this room is alive/.test(document.getElementById("banner").textContent) && /left here/.test(document.getElementById("compass-text").textContent), null, 3000);
  const where = (await dbg(page)).me;
  check("the lock sleeps while the room is fought over", asleep, asleep ? "" : `banner "${await page.textContent("#banner")}", needle "${await page.textContent("#compass-text")}", he is ${(where.x - st.x).toFixed(1)}, ${(where.z - st.z).toFixed(1)} from the lock`);
  check("and they fall to his sword", await clearRoom(st));
  check("fighting makes him stronger", (await dbg(page)).profile.xp > 0);
  const mazeDoor = await door(st);
  await around(st, st.x, st.z + 11);
  st = await site(page, "ratchet");
  const rs = st.view.spec;
  const padAt = (i) => [st.x + (i - rs.pads.length / 2) * 3.6, st.z + 5];
  const stepOn = async (i) => {
    await settle(st, padAt(i)[0], padAt(i)[1] + 3.4);
    await walk(page, padAt(i)[0], padAt(i)[1] + 3.4, st.index);
    await walk(page, ...padAt(i), st.index);
    await walk(page, padAt(i)[0], padAt(i)[1] + 3.4, st.index);
  };
  const boltAt = async () => (await site(page, "ratchet")).view.state.at;
  // the same rules the room keeps, to know ahead what a throw will do
  const thrown = (at, pad) => (at + pad > rs.target || rs.broken.includes(at + pad) ? 0 : at + pad);
  await sleep(500);
  await shot(page, "4-ratchet-door");
  // (something may wander in as he arrives: the room is quiet, and its lock awake, before its words are read)
  await settle(st, st.x, st.z + 11);
  await until(page, () => /Throw the bolt/.test(document.getElementById("banner").textContent), null, 6000);
  const words = await page.textContent("#banner");
  check("the lock says only what to try: there is no sum on it and no number", /Throw the bolt into the lock/.test(words) && !/[0-9×÷=+]/.test(words), words);
  // a stone whose throws never land in the lock: he steps on it until the bolt goes past and springs back
  let dud = rs.pads.findIndex((pad) => { let at = 0; for (let k = 0; k < 20; k++) { const to = thrown(at, pad); if (to === rs.target) return false; if (to === 0) return true; at = to; } return true; });
  if (dud >= 0) {
    for (let k = 0; k < 14; k++) {
      await stepOn(dud);
      if (/Too far|broken/.test(await page.textContent("#say")) && !(await page.isHidden("#say"))) break;
    }
    check("a throw that goes wrong costs nothing: the bolt springs back, and he is told what happened, not what to do", (await boltAt()) === 0 && /Too far! The bolt struck the end|That notch is broken/.test(await page.textContent("#say")), await page.textContent("#say"));
  }
  await stepOn(0);
  const out = await boltAt();
  await stepOn(rs.pads.length);
  check("a stone takes the bolt back to the start whenever he likes", out === (thrown(0, rs.pads[0]) || 0) && (await boltAt()) === 0, `out to ${out}`);
  // the shortest way there, found the way he would find it: by where each throw lands
  const seenAt = new Map([[0, null]]);
  const todo = [0];
  while (todo.length && !seenAt.has(rs.target)) {
    const at = todo.shift();
    rs.pads.forEach((pad, i) => { const to = thrown(at, pad); if (to && !seenAt.has(to)) { seenAt.set(to, { from: at, pad: i }); todo.push(to); } });
  }
  const way = [];
  for (let at = rs.target; at; at = seenAt.get(at).from) way.unshift(seenAt.get(at).pad);
  if (mazeDoor) check("its far door is shut until the lock is worked", mazeDoor.shut === true);
  for (const i of way) await stepOn(i);
  // ---- the cut scene: the Hush lets go of the room, and the story moves on a beat ----
  {
    check("opening a lock starts its cut scene: two bars close in and the page is named", await until(page, () => window.__wesley.debug().cine && !document.getElementById("cine").hidden, null, 5000) && (await page.textContent("#cine-title")) === "The Ratchet Door" && (await page.textContent("#cine-kicker")) === "Page 1 of 8", `${rs.pads.join("/")} to ${rs.target}: ${way.map((i) => rs.pads[i]).join(" + ")}`);
    check("Ember tells the next beat of the story over it", /^Ha! The door opened/.test(await page.textContent("#cine-text")) && (await page.textContent("#cine-who")) === "Ember");
    const before = (await dbg(page)).view;
    await sleep(2700);
    const pulled = (await dbg(page)).view;
    await shot(page, "4-cut-scene");
    check("the camera rises over the room, and the game's buttons step aside", pulled > before + 8 && (await page.evaluate(() => getComputedStyle(document.getElementById("stats")).opacity)) === "0", `${before.toFixed(0)} to ${pulled.toFixed(0)} steps tall`);
    await page.click("#cine-next");
    check("it ends when he goes on, and nothing stands between him and the next room but the page he won", await until(page, () => !window.__wesley.debug().cine && !window.__wesley.debug().lesson && !document.getElementById("pagecard").hidden, null, 4000));
  }
  check("the first page, wherever it is found, tells the story's first beat", /^Ember\s*Ha! The door opened/.test(await page.textContent("#pagecard-story")));
  check("the card does not hand him an equation: how it is written is kept in the Atlas for whoever looks", await page.isHidden("#pagecard-formal"));

  // ---- Wren's page about it: there to read if he likes, never in his way ----
  {
    check("the page Wren wrote about it is offered, not imposed", (await page.isVisible("#pagecard-read")) && /Read Wren's page/.test(await page.textContent("#pagecard-read")));
    await page.click("#pagecard-read");
    const l = await passLesson(page);
    check("reading it, Bento tells the idea in general, in his own voice", !!l && l.title.endsWith(story.lessons.ratchet.title) && l.first === story.lessons.ratchet.lines[0], l ? l.title : "no page came up");
    const voiced = await Promise.all([...story.lessons.ratchet.lines, story.lessons.ratchet.turn, story.lessons.ratchet.done].map((t) => fetch(`${s.url}/voice/${key(t)}.mp3`).then((r) => r.status === 200)));
    check("every line of it voiced ahead of time", voiced.every(Boolean));
    check("it ends with a turn of his own", !!l && l.held && l.stamp === `Mastered: ${story.lessons.ratchet.skill}`, l ? `"${l.stamp}"` : "");
    await shot(page, "4a-lesson");
    await endLesson(page);
    const d = await dbg(page);
    check("landing the bolt in the lock earns the page", !d.lesson && !!d.profile.pages[st.key] && d.profile.pages[st.key].title === "The Ratchet Door");
  }

  // ---- the two trees: a page is a point of tech, a level a point of skill ----
  {
    check("the star shows he has something to spend", await until(page, () => !document.getElementById("skills-badge").hidden && Number(document.getElementById("skills-badge").textContent) >= 1, null, 4000));
    await page.click("#tool-skills");
    await page.click('#skills-body [data-skill="car.battery"]');
    check("a thing he can learn says what it does", /drives half again as long/.test(await page.textContent(".node-detail")) && (await page.isVisible("#skill-learn")));
    await page.click('#skills-body [data-skill="car.ram"]');
    check("one he cannot learn yet says why", /Learn Fast Charge first/.test(await page.textContent(".node-detail")) && !(await page.isVisible("#skill-learn")));
    await page.click('#skills-body [data-skill="car.battery"]');
    await page.click("#skill-learn");
    check("his first page buys his first tech", await until(page, () => window.__wesley.debug().profile.skills.includes("car.battery") && document.querySelector('[data-skill="car.battery"]').classList.contains("has"), null, 5000));
    await sleep(400);
    await shot(page, "4b-trees");
    const lv = (await dbg(page)).me.level;
    if (lv >= 2) {
      await page.click('#skills-body [data-skill="blade.heavy"]');
      await page.click("#skill-learn");
      check("and a level buys a skill", await until(page, () => window.__wesley.debug().profile.skills.includes("blade.heavy"), null, 5000));
    }
    await page.keyboard.press("Escape");
    check("the panel closes and the game goes on", !(await dbg(page)).talking && (await page.isHidden("#skills")));
  }
  if (mazeDoor) check("and opens the door", (await door(st)).shut === false);

  // ---- the Lantern Run (a race he steps into) ----
  const mini = () => page.evaluate(() => window.__mini?.debug() ?? null);
  const tapMini = async (pt) => {
    const box = await page.locator("#mini-canvas").boundingBox();
    await page.mouse.click(box.x + pt.x, box.y + pt.y);
    await sleep(140);
  };
  const stepIn = async (c, x, z) => {
    await walk(page, x, z, c.index);
    await settle(c, x, z);
    await until(page, () => !document.getElementById("act").hidden, null, 5000);
    await page.keyboard.press("e");
  };
  let rc = await site(page, "race");
  await walk(page, rc.x, rc.z + 12, rc.index);
  await clearRoom(rc);
  await around(rc, rc.x, rc.z + 12);
  check("a lock that is a game shows itself in the room: a cart at a starting arch", (await page.textContent("#banner")).includes("Lantern Run"));
  await shot(page, "5-the-cart");
  await stepIn(rc, rc.x, rc.z + 6.2);
  check("walking up to the cart and pressing the button steps into the race", await until(page, () => !document.getElementById("mini").hidden && window.__mini?.debug()?.next, null, 5000));
  const lineup = await page.evaluate(() => window.__mini.debug());
  check("he races in his own car, against one of his crew by name", lineup.car === "tesla" && ["Avery", "Sara", "Emma", "Jacob", "Art", "Carol"].includes(lineup.against), `${lineup.car} against ${lineup.against}`);
  rc = await site(page, "race");
  let missedOnce = false;
  let shotRace = false;
  const jumps = rc.view.spec.jumps;
  check("nothing on the race is a sum: there are gaps, ramps and a gear stick", jumps.length === 6 && jumps.every((j) => j.ramps.length === 3 && j.gap >= 2) && lineup.lever.length === 3 && lineup.gear === 1, JSON.stringify(jumps[0]));
  for (let guard = 0; guard < 700; guard++) {
    const m = await mini();
    if (!m || m.over) break;
    if (m.next && !m.flying) {
      // every lane and gear he could arrive in, and how far each would carry him
      const ways = [0, 1, 2].flatMap((lane) => [1, 2, 3].map((gear) => ({ lane, gear, far: m.next.ramps[lane] * gear })));
      // the first gap missed on purpose (short if he can), to see what a miss costs; every one after it clean
      const want = m.next.index === 0
        ? (ways.find((x) => x.far < m.next.gap) ?? ways.find((x) => x.far !== m.next.gap))
        : ways.find((x) => x.far === m.next.gap);
      if (m.lane !== want.lane) await page.keyboard.press(m.lane < want.lane ? "ArrowRight" : "ArrowLeft");
      else if (m.gear !== want.gear) await page.keyboard.press(m.gear < want.gear ? "ArrowUp" : "ArrowDown");
      if (m.next.index === 1 && m.next.ahead < 70 && !shotRace) { shotRace = true; await shot(page, "6-lantern-run"); }
    }
    if (m.throws.length >= 1 && m.throws[0] !== jumps[0].gap) missedOnce = true;
    await sleep(90);
  }
  const ran = await mini();
  check("a jump that misses is counted, and costs him only time", missedOnce, ran ? `carried ${ran.throws.join(", ")} over gaps of ${jumps.map((j) => j.gap).join(", ")}` : "");
  check("the race is won by landing clean jumps", await until(page, () => window.__mini?.debug()?.over === "won" || document.getElementById("mini").hidden, null, 8000));
  await passCine(page);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 8000);
  check("winning the Lantern Run earns the page, and the game steps back out", (await page.isHidden("#mini")) && (await page.textContent("#pagecard-title")) === "The Lantern Run");
  await dismissPage(page);

  // ---- the rolling bridge (calculus, with no symbols until the end) ----
  let fl = await site(page, "flow");
  await walk(page, fl.x, fl.z + 12, fl.index);
  await clearRoom(fl);
  fl = await site(page, "flow");
  const flow = fl.view.spec;
  const fault = (bars) => {
    const total = bars.reduce((a, b) => a + b, 0);
    if (total !== flow.gap || bars[0] > 1) return true;
    for (let i = 1; i < bars.length; i++) if (Math.abs(bars[i] - bars[i - 1]) > 1) return true;
    return false;
  };
  let plan = null;
  for (let n = 0; n < (flow.max + 1) ** flow.seconds && !plan; n++) {
    const bars = Array.from({ length: flow.seconds }, (_, i) => Math.floor(n / (flow.max + 1) ** i) % (flow.max + 1));
    if (!fault(bars)) plan = bars;
  }
  const second = (i) => [fl.x + (i - (flow.seconds - 1) / 2) * 3.4, fl.z + 4.5];
  const pressSecond = async (i, times) => {
    for (let n = 0; n < times; n++) {
      await settle(fl, second(i)[0], second(i)[1] + 3.6);
      await walk(page, second(i)[0], second(i)[1] + 3.6, fl.index);
      await walk(page, ...second(i), fl.index);
      await walk(page, second(i)[0], second(i)[1] + 3.6, fl.index);
    }
  };
  await around(fl, fl.x, fl.z + 12);
  await walk(page, second(0)[0], second(0)[1] + 3.6, fl.index);
  for (let i = 0; i < flow.seconds; i++) {
    const have = (await site(page, "flow")).view.state.bars[i];
    await pressSecond(i, (plan[i] - have + flow.max + 1) % (flow.max + 1));
    if (i === 1) await shot(page, "7-rolling-bridge");
  }
  check("a plan that adds up opens nothing until he sends the cart", !(await site(page, "flow")).view.solved);
  // the green stone at the end of the row sends it
  const go = second(flow.seconds);
  await settle(fl, go[0], go[1] + 3.6);
  await walk(page, go[0], go[1] + 3.6, fl.index);
  await walk(page, ...go, fl.index);
  await passCine(page);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("a plan of speeds that adds up carries the bridge across; how that is written is kept in the Atlas, not put on the card", (await page.textContent("#pagecard-title")) === "The Rolling Bridge" && (await page.isHidden("#pagecard-formal")) && /∫/.test((await dbg(page)).profile.pages[fl.key]?.formal ?? ""), `${plan.join(" + ")} = ${flow.gap}`);
  check("the rolling bridge earns the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[fl.key]);

  // ---- the hall of light (turning mirrors, real angles) ----
  let mr = await site(page, "mirrors");
  await walk(page, mr.x, mr.z + 12, mr.index);
  await clearRoom(mr);
  await around(mr, mr.x, mr.z + 12);
  mr = await site(page, "mirrors");
  const ms = mr.view.spec;
  const trace = (turn) => {
    let ox = ms.lamp.x, oz = ms.lamp.z, dx = Math.cos(ms.aim), dz = Math.sin(ms.aim), last = -1;
    for (let b = 0; b < 6; b++) {
      let best = 26, which = -2;
      const cx = ms.crystal.x - ox, cz = ms.crystal.z - oz, along = cx * dx + cz * dz, off = Math.abs(cx * dz - cz * dx);
      if (along > 0 && off < 1.0 && along < best) { best = along; which = -1; }
      ms.mirrors.forEach((m, i) => {
        if (i === last) return;
        const a = (turn[i] * 15 * Math.PI) / 180, ux = Math.cos(a), uz = Math.sin(a), det = dx * -uz - dz * -ux;
        if (Math.abs(det) < 1e-6) return;
        const px = m.x - ox, pz = m.z - oz, t = (px * -uz - pz * -ux) / det, sA = (dx * pz - dz * px) / det;
        if (t > 0.05 && t < best && Math.abs(sA) <= 1.5) { best = t; which = i; }
      });
      ox += dx * best; oz += dz * best;
      if (which === -1) return true;
      if (which < 0) return false;
      const a = (turn[which] * 15 * Math.PI) / 180, nx = -Math.sin(a), nz = Math.cos(a), dot = dx * nx + dz * nz;
      dx -= 2 * dot * nx; dz -= 2 * dot * nz; last = which;
    }
    return false;
  };
  let goal = null;
  for (let n = 0; n < 12 ** ms.mirrors.length && !goal; n++) {
    const turn = ms.mirrors.map((_, i) => Math.floor(n / 12 ** i) % 12);
    if (trace(turn)) goal = turn;
  }
  await shot(page, "8-mirrors");
  check("the beam shows the angle it arrives at and leaves at", (await dbg(page)).sites[mr.index].view.state.turn.length === ms.mirrors.length);
  for (let k = ms.mirrors.length - 1; k >= 0; k--) {
    const m = ms.mirrors[k];
    await walk(page, mr.x + m.x + 0.2, mr.z + m.z + 1.5, mr.index);
    for (let n = 0; n < 12; n++) {
      const now = (await dbg(page)).sites[mr.index].view;
      if (now.solved || now.state.turn[k] === goal[k]) break;
      await settle(mr, mr.x + m.x + 0.2, mr.z + m.z + 1.5);
      await face(page, mr.x + m.x, mr.z + m.z);
      await swing(page);
      await sleep(120);
    }
  }
  await passCine(page);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("turning the mirrors to the right angles lights the crystal; the law's name waits in the Atlas", (await page.isHidden("#pagecard-formal")) && /angle in = angle out/.test((await dbg(page)).profile.pages[mr.key]?.formal ?? ""));
  check("the hall of light earns the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[mr.key]);
  check("four pages do not wake the Warden", (await dbg(page)).profile.unlocked === 0 && !(await dbg(page)).boss);

  // ---- the totem range (bow, in order) ----
  let tg = await site(page, "targets");
  await walk(page, tg.x, tg.z + 12, tg.index);
  await clearRoom(tg);
  await around(tg, tg.x, tg.z + 12);
  await walk(page, tg.x, tg.z + 6, tg.index);
  tg = await site(page, "targets");
  await shot(page, "8b-totems");
  const order = [0, 1, 2, 3].map((step) => tg.view.spec.shown.indexOf(step));
  const shootTotem = async (i) => { await settle(tg, tg.x, tg.z + 6); await walk(page, tg.x, tg.z + 6, tg.index); await face(page, tg.x + (i - 1.5) * 4.2, tg.z - 7.5 + Math.abs(i - 1.5) * 0.9); await shoot(page); };
  await shootTotem(order[0]);
  await shootTotem(order[2]);
  check("a totem shot out of order sends the count back to the start, with a hint",
    await until(page, (idx) => window.__wesley.debug().sites[idx].view.state.next === 0 && !document.getElementById("say").hidden, tg.index, 3000));
  for (let n = 0; n < 4; n++) {
    await shootTotem(order[n]);
    await until(page, ([idx, want]) => { const v = window.__wesley.debug().sites[idx].view; return v.solved || v.state.next > want; }, [tg.index, n], 3000);
  }
  await passCine(page);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("the fifth page wakes a Warden at the stairs instead of opening them",
    /Warden has woken/.test(await page.textContent("#pagecard-more")) && /woke up by the stairs/.test(await page.textContent("#pagecard-story")));
  check("four arrows in the right order earn the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[tg.key], tg.view.spec.prompt);

  // ---- an Echo (history: their memories are cards to put in order) ----
  const helpEcho = async (ec, tryWrong) => {
    await stepIn(ec, ec.x, ec.z + 1);
    await until(page, () => window.__wesley.debug().talking);
    const e = (await dbg(page)).sites[ec.index].view.spec.echo;
    const first = await page.textContent("#dialog-text");
    for (let i = 0; i <= e.intro.length; i++) { await sleep(200); await page.keyboard.press("Enter"); }
    await until(page, () => !document.getElementById("mini").hidden && window.__mini?.debug()?.cards?.length === 4, null, 5000);
    const still = () => until(page, () => { const m = window.__mini?.debug(); return !m || (!m.running && (m.finished || m.full === false || m.ask)); }, null, 6000);
    let hinted = true;
    if (tryWrong) {
      // put the pictures on the film last to first, which is never right, and run it: it jumps at the
      // first wrong frame, that frame and the rest fall back to the table, and the Echo says why
      const m0 = await mini();
      for (const step of [3, 2, 1, 0]) await tapMini(m0.cards[m0.carries.indexOf(step)]);
      await shot(page, "9-film-strip");
      await tapMini((await mini()).ask);
      await until(page, () => window.__mini?.debug()?.tries === 1, null, 6000);
      const m1 = await mini();
      hinted = m1.note.includes(e.memory.why) && /The film jumps at picture 1/.test(m1.note) && m1.steps.every((x) => x === -1);
    }
    // each picture in turn goes to the first empty frame: first, then second, then third, then last
    for (let k = 0; k < 4; k++) {
      const m = await mini();
      if (m.steps[k] === k) continue;
      await tapMini(m.cards[m.carries.indexOf(k)]);
    }
    const sorted = (await mini()).steps.join("") === "0123";
    await tapMini((await mini()).ask);
    await still();
    return { e, first, hinted, sorted };
  };
  let ec = await site(page, "echo");
  await walk(page, ec.x, ec.z + 12, ec.index);
  await clearRoom(ec);
  await around(ec, ec.x, ec.z + 12);
  const told = await helpEcho(ec, true);
  await shot(page, "9-memory-cards");
  check("the Echo tells who they are, then lays their memory out as four pictures and an empty strip of film", told.first === told.e.intro[0]);
  check("a film run out of order jumps at the first wrong picture, drops it back, and the Echo says why", told.hinted);
  check("the pictures go back on the film first to last", told.sorted);
  await passCine(page);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 8000);
  check("helping the Echo remember earns their keepsake", (await page.textContent("#pagecard-title")) === told.e.gift.name && (await dismissPage(page)), told.e.gift.name);

  // ---- the paint bench (art: mix, look, then brush it on) ----
  let mx = await site(page, "mixing");
  await walk(page, mx.x, mx.z + 12, mx.index);
  await clearRoom(mx);
  await around(mx, mx.x, mx.z + 12);
  await stepIn(mx, mx.x, mx.z + 6.2);
  await until(page, () => !document.getElementById("mini").hidden && window.__mini?.debug()?.jars?.length >= 3, null, 5000);
  const RECIPE = { orange: ["red", "yellow"], green: ["blue", "yellow"], purple: ["blue", "red"] };
  const jar = async (name) => tapMini((await mini()).jars.find((j) => j.name === name));
  // one paint alone, brushed on: he is told what it is and what to try
  await jar("red");
  await tapMini((await mini()).brush);
  check("a wrong color is named for what it is, and nothing is lost", /not what it asked for/.test((await mini()).note) && (await mini()).round === 0);
  await tapMini((await mini()).empty);
  for (let r = 0; r < 3; r++) {
    const m = await mini();
    if (!m || m.finished) break;
    for (const name of RECIPE[m.want]) await jar(name);
    if (r === 0) {
      check("the bowl shows what two paints make before he commits", new RegExp(`make ${m.want}`).test((await mini()).note));
      await shot(page, "10-paint-bench");
    }
    await tapMini((await mini()).brush);
  }
  await passCine(page);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 8000);
  check("mixing the right paints gives the statue its colors back", (await page.textContent("#pagecard-title")) === "The Gray Statue" && (await dismissPage(page)) && !!(await dbg(page)).profile.pages[mx.key]);

  // ---- the Atlas, then the Warden ----
  let d = await dbg(page);
  check("seven pages, and the stairs are still shut", d.profile.unlocked === 0 && Object.keys(d.profile.pages).length === 7);
  await page.keyboard.press("m");
  await sleep(500);
  await shot(page, "11-atlas");
  check("the Atlas keeps the story so far, in order", (await page.locator("#atlas-story p").count()) === 7 && /woke up by the stairs/.test(await page.locator("#atlas-story p").nth(4).textContent()));
  check("the Atlas lists the pages, how each is written, and what he is getting good at",
    (await page.locator("#atlas-pages .entry").count()) === 7 && (await page.locator("#atlas-pages .entry code").count()) === 7 && (await page.locator("#atlas-skills .skill").count()) >= 4);
  await page.keyboard.press("Escape");
  // stand in the corridor into the Warden's hall: it cannot leave the hall, and arrows reach
  const lastLock = d.sites.find((x) => x.main && x.order === 4);
  const ux = Math.sign(Math.round(lastLock.x - d.world.arena.x));
  const uz = Math.sign(Math.round(lastLock.z - d.world.arena.z));
  const post = [d.world.arena.x + ux * 18.5, d.world.arena.z + uz * 18.5];
  // the corridor has its own pack: deal with it from the last lock's side before stepping up
  await walk(page, d.world.arena.x + ux * 34, d.world.arena.z + uz * 34);
  await clearRoom({ x: d.world.arena.x + ux * 24, z: d.world.arena.z + uz * 24, index: -1 });
  await walk(page, ...post);
  check("the Warden rises when he reaches its hall with five pages",
    await until(page, () => window.__wesley.debug().boss && !document.getElementById("bossbar").hidden, null, 8000) && /Tally/.test(await page.textContent("#boss-name")));
  await sleep(1200);
  await shot(page, "12-warden");
  let down = false;
  let sawShieldBreak = false;
  for (let i = 0; i < 90 && !down; i++) {
    const b = (await dbg(page)).boss;
    if (!b || b.st === 5) { down = true; break; }
    const me = (await dbg(page)).me;
    if (Math.hypot(me.x - post[0], me.z - post[1]) > 2) await walk(page, ...post);
    if (b.shield) {
      const o = b.orbs.find((x) => !x.out);
      await face(page, o.x, o.z);
    } else {
      sawShieldBreak = true;
      await face(page, b.x, b.z);
    }
    await shoot(page);
  }
  check("the right orb breaks its shield", sawShieldBreak);
  check("the Warden falls to answers and arrows", down || (await until(page, () => { const b = window.__wesley.debug().boss; return !b || b.st === 5; }, null, 5000)));
  check("the voice in the fog and the spark turn the plot", await until(page, () => window.__wesley.debug().talking && document.getElementById("dialog-who").textContent === "The Gray Keeper", null, 6000));
  await sleep(300);
  await page.keyboard.press("Enter");
  await sleep(300);
  check("and Ember answers", (await page.textContent("#dialog-who")) === "Ember");
  await page.keyboard.press("Enter");
  await sleep(300);
  await shot(page, "13-was-it-bad");
  check("then Bento asks whether the Warden was bad, with no wrong answer",
    (await page.textContent("#dialog-who")) === "Bento" && /Was Tally bad\?/.test(await page.textContent("#dialog-text")) && (await page.locator("#dialog-choices button").count()) === 3);
  await page.keyboard.press("3");
  check("and meets the answer he is given", await until(page, () => /good or bad for someone/.test(document.getElementById("dialog-text").textContent), null, 4000));
  await sleep(200);
  await page.keyboard.press("Enter");
  d = await dbg(page);
  check("beating the Warden opens the stairs", d.profile.unlocked === 1 && !d.talking);
  await walk(page, d.world.gate.x, d.world.gate.z + 2.2);
  await until(page, () => !document.getElementById("act").hidden, null, 4000);
  await page.keyboard.press("e");
  await until(page, () => window.__wesley.debug().talking);
  await page.keyboard.press("1");
  check("the stairs lead down to the next level", await until(page, () => window.__wesley.debug().world.realm === 1, null, 15000), (await dbg(page)).world.name);
  check("a new level opens with its own chapter", await until(page, () => /Ember Vaults/.test(document.getElementById("dialog-text").textContent) && document.getElementById("dialog-where").textContent === "The Voice in the Fog", null, 6000));
  for (let i = 0; i < 3; i++) { await sleep(200); await page.keyboard.press("Enter"); }
  await sleep(3400);
  await shot(page, "14-next-level");

  // ---- a Murk ----
  await until(page, () => window.__wesley.debug().foes.some((f) => f.kind === "murk" && f.st !== 5), null, 8000);
  d = await dbg(page);
  const foe = d.foes.filter((f) => f.kind === "murk").sort((a, b) => Math.hypot(a.x - d.me.x, a.z - d.me.z) - Math.hypot(b.x - d.me.x, b.z - d.me.z))[0];
  await walk(page, foe.x + 2.5, foe.z + 2.5);
  let beaten = false;
  for (let i = 0; i < 40 && !beaten; i++) {
    d = await dbg(page);
    const near = d.foes.filter((f) => f.st !== 5).sort((a, b) => Math.hypot(a.x - d.me.x, a.z - d.me.z) - Math.hypot(b.x - d.me.x, b.z - d.me.z))[0];
    if (!near) break;
    if (Math.hypot(near.x - d.me.x, near.z - d.me.z) > 3) await walk(page, near.x + 1.2, near.z + 1.2);
    await swing(page);
    if (i === 2) await shot(page, "13-murks");
    beaten = (await dbg(page)).profile.defeated > 0;
  }
  check("the sword beats a Murk on the next level too", beaten);

  // ---- back home, and a friend arrives ----
  d = await dbg(page);
  await walk(page, d.world.gate.x, d.world.gate.z + 2.2);
  await until(page, () => !document.getElementById("act").hidden, null, 4000);
  await page.keyboard.press("e");
  await until(page, () => window.__wesley.debug().talking);
  await page.keyboard.press("1");
  check("the stairs also lead back up", await until(page, () => window.__wesley.debug().world.realm === 0, null, 15000));

  const maxCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, permissions: ["camera", "microphone"] });
  const max = await enter(maxCtx, s.invite("Cousin Max"));
  for (let i = 0; i < 5; i++) { await sleep(250); await max.locator("#dialog-choices button").first().tap().catch(() => {}); }
  check("a second player appears in Wesley's world, by name",
    await until(page, () => window.__wesley.debug().others.some((o) => o.name === "Cousin Max"), null, 8000));
  check("a tablet gets the thumb stick and the three buttons", (await max.isVisible("#stick")) && (await max.isVisible("#btn-sword")) && (await max.isVisible("#btn-bow")));
  await max.tap("#tool-chat");
  await max.fill("#chatinput", "hi wes!");
  await max.press("#chatinput", "Enter");
  check("what one player types, the other reads", await until(page, () => /Cousin Max.*hi wes!/.test(document.getElementById("chatlog").textContent), null, 5000));
  await max.tap("#tool-cam");
  const sawFace = await until(page, () => window.__wesley.debug().others.some((o) => o.hasFace) && [...document.querySelectorAll("#faces video")].some((v) => v.videoWidth > 0), null, 20000);
  check("a camera turned on by one player shows over their head for the other", sawFace);
  await max.tap("#tool-mic");
  check("a microphone turned on reaches the other player",
    await until(page, () => [...document.querySelectorAll("#faces video")].some((v) => v.srcObject?.getAudioTracks().some((t) => t.readyState === "live")), null, 15000));
  await sleep(1500);

  // ---- one adventure: watching a friend's activity, pointing at it, and following on the stairs ----
  {
    await page.keyboard.press("m");
    await until(page, () => !!document.querySelector('#atlas-lessons [data-lesson="flow"]'), null, 4000);
    await page.click('#atlas-lessons [data-lesson="flow"]');
    check("a lesson he has had can be played again from the Atlas", await until(page, () => window.__wesley.debug().lesson, null, 4000));
    check("a friend on the level is shown, small and live, what he is doing", await until(max, () => !document.getElementById("show-pill").hidden && document.getElementById("show-text").textContent.startsWith("Wesley is in Adding Up.") && document.getElementById("show-thumb").naturalWidth > 0, null, 6000));
    await max.tap("#show-pill");
    const large = await until(max, () => !document.getElementById("watch").hidden && document.getElementById("watch-frame").naturalWidth >= 300, null, 4000);
    check("a tap opens it large, with what Bento is saying under it", large && (await max.textContent("#watch-caption")) === story.lessons.flow.lines[0], await max.textContent("#watch-title"));
    await sleep(600);
    await shot(max, "14a-watching");
    const pic = await max.locator("#watch-frame").boundingBox();
    await max.touchscreen.tap(pic.x + pic.width / 2, pic.y + pic.height / 2);
    check("the friend taps the picture, and the one playing sees where, under the friend's name", await until(page, () => window.__wesley.debug().pings.some((p) => p.name === "Cousin Max" && Math.abs(p.x - 0.5) < 0.12 && Math.abs(p.y - 0.5) < 0.12), null, 4000));
    await sleep(300);
    await shot(page, "14b-pointed-at");
    // helping: when it is his turn, a friend's taps count in his game as his own would
    for (let i = 0; i < 6; i++) {
      const d = await page.evaluate(() => window.__lesson?.debug());
      if (!d || d.turn) break;
      await page.click("#lesson-next");
      await sleep(160);
    }
    await until(max, () => /Your turn/.test(document.getElementById("watch-caption").textContent), null, 4000);
    for (let i = 0; i < 24; i++) {
      const d = await page.evaluate(() => window.__lesson?.debug());
      if (!d || d.won) break;
      if (d.hint) await max.touchscreen.tap(pic.x + d.hint.x * pic.width, pic.y + d.hint.y * pic.height);
      await sleep(260);
    }
    check("a friend who is watching can tap to help: their taps finish his turn with him", await until(page, () => window.__lesson?.debug()?.won, null, 4000));
    check("but the last tap, to go on, is his own", await page.isVisible("#lesson-next") && (await dbg(page)).lesson);
    await page.click("#lesson-next");
    check("when he finishes, he is out of it, and so is whoever was watching", await until(page, () => !window.__wesley.debug().lesson, null, 3000) && await until(max, () => document.getElementById("watch").hidden && document.getElementById("show-pill").hidden, null, 9000));

    // the stairs: the friend left behind is offered the way after him, though she has opened no stairs herself
    const stairs = async () => {
      const g = (await dbg(page)).world.gate;
      // (he may be back at the start of the level, a whole road of rooms away: he goes round the walls, not through them)
      await route(page, await wayTo(page, g.x, g.z + 2.2));
      await until(page, () => !document.getElementById("act").hidden, null, 4000);
      await page.keyboard.press("e");
      await until(page, () => window.__wesley.debug().talking);
      await page.keyboard.press("1");
    };
    await stairs();
    let down = await until(page, () => window.__wesley.debug().world.realm === 1, null, 15000);
    // The walk to the stairs is taken in steps and gives up if something stands in the way (on 11-29 it
    // failed three ships out of four, every wait after it running out). He tries once more, as he would,
    // and if he is still upstairs the step says where he stood, so the next failure explains itself.
    if (!down) {
      await stairs();
      down = await until(page, () => window.__wesley.debug().world.realm === 1, null, 15000);
    }
    const stood = await page.evaluate(() => {
      const d = window.__wesley.debug(), g = d.world.gate, me = window.__wesley.me;
      return `level ${d.world.realm}, ${g ? Math.hypot(me.x - g.x, me.z - g.z).toFixed(1) : "?"} from the stairs, talking ${!!d.talking}, lesson ${!!d.lesson}, cut scene ${!!d.cine}, button ${document.getElementById("act").hidden ? "hidden" : "shown"}`;
    }).catch((e) => String(e));
    check("when he takes the stairs, the friend is offered the way after him", down && await until(max, () => !document.getElementById("follow").hidden && /Go with Wesley/.test(document.getElementById("follow").textContent), null, 6000), stood);
    await max.tap("#follow");
    const followed = await until(max, () => window.__wesley.debug().world?.realm === 1, null, 15000);
    const guest = await max.evaluate(() => window.__wesley.debug().profile.unlocked);
    check("and goes down with him, to a level she had not opened herself", followed && guest === 0, `her own stairs: ${guest}`);
    check("they are together again there", await until(page, () => window.__wesley.debug().others.some((o) => o.name === "Cousin Max"), null, 8000));
    for (let i = 0; i < 5; i++) { await sleep(250); await max.locator("#dialog-choices button").first().tap({ timeout: 600 }).catch(() => {}); }
    await stairs();
    await until(page, () => window.__wesley.debug().world.realm === 0, null, 15000);
    await until(max, () => !document.getElementById("follow").hidden, null, 6000);
    await max.tap("#follow");
    check("and back up the same way", (await until(max, () => window.__wesley.debug().world?.realm === 0, null, 15000)) && (await until(page, () => window.__wesley.debug().others.some((o) => o.name === "Cousin Max"), null, 8000)));
  }
  await shot(page, "14-friend-on-camera");
  await shot(max, "15-tablet");

  // ---- no connection ----
  await page.evaluate(() => navigator.serviceWorker.ready);
  await sleep(800);
  await wes.setOffline(true);
  await page.reload();
  await page.waitForSelector("#cover-play:not([hidden])", { timeout: 15000 });
  check("with no connection the game still opens, and says so", /no connection/.test(await page.textContent("#cover-text")));
  await page.click("#cover-play");
  await page.waitForFunction(() => window.__wesley?.debug().world, null, { timeout: 20000 });
  d = await dbg(page);
  check("offline he keeps his pages and plays alone", Object.keys(d.profile.pages).length === 7 && d.others.length === 0);
  let ec2 = (await dbg(page)).sites.filter((x) => x.kind === "echo").find((x) => !x.collected);
  await walk(page, ec2.x, ec2.z + 12, ec2.index);
  await clearRoom(ec2);
  await around(ec2, ec2.x, ec2.z + 12);
  await helpEcho(ec2, false);
  check("a page can be earned with no connection", await dismissPage(page) && Object.keys((await dbg(page)).profile.pages).length === 8);
  await wes.setOffline(false);
  await page.reload();
  await page.waitForSelector("#cover-play:not([hidden])", { timeout: 15000 });
  const home = await page.evaluate(() => fetch("/api/me").then((r) => r.json()));
  check("and it comes home when the connection returns", Object.keys(home.profile.pages).length === 8);

  // ---- inviting someone from inside the game, by a code to scan ----
  {
    await page.click("#cover-play");
    await page.waitForFunction(() => window.__wesley?.debug().world, null, { timeout: 20000 });
    const kid = await page.evaluate(() => fetch("/api/invites").then((r) => r.status));
    check("a player without admin rights is offered no way to invite, and is refused if he asks anyway", kid === 403 && (await page.isHidden("#tool-invite")), `status ${kid}`);

    const dadLink = s.invite("Dad");
    s.admin("admin", "Dad");
    // a phone held upright: the narrowest screen anyone will invite from (Felix, on his: "I don't see how to invite")
    const dadCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, isMobile: true });
    const dad = await enter(dadCtx, dadLink);
    for (let i = 0; i < 6; i++) { await sleep(250); await dad.locator("#dialog-choices button").first().tap({ timeout: 800 }).catch(() => {}); }
    const btn = await dad.locator("#tool-invite").boundingBox();
    check("someone with admin rights has an invite button on screen, big enough for a thumb", !!btn && btn.width >= 40 && btn.x >= 0 && btn.x + btn.width <= 412 && btn.y >= 0);
    await shot(dad, "16a-invite-button");
    await dad.tap("#tool-invite");
    check("it opens the list of who can play", await until(dad, () => !document.getElementById("invite").hidden && /Wesley/.test(document.getElementById("people-list").textContent) && /Dad\s*you · can invite/.test(document.getElementById("people-list").textContent), null, 5000));
    await dad.fill("#people-name", "Avery");
    await dad.tap("#people-new button");
    check("inviting someone shows their link as a code", await until(dad, () => !document.getElementById("qr").hidden && /\/join\//.test(document.getElementById("qr-link").textContent), null, 5000));
    await sleep(300);
    await shot(dad, "16-invite-code");
    // read the code the way a camera would
    const img = await dad.evaluate(() => {
      const c = document.getElementById("qr-code");
      const small = document.createElement("canvas");
      small.width = small.height = Math.round(c.width / 2);
      const g = small.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.drawImage(c, 0, 0, small.width, small.height);
      return { w: small.width, data: Array.from(g.getImageData(0, 0, small.width, small.height).data) };
    });
    const jsQR = (await import("jsqr")).default;
    const scanned = jsQR(new Uint8ClampedArray(img.data), img.w, img.w)?.data ?? "";
    const shown = await dad.textContent("#qr-link");
    check("the code reads back as that link", scanned === shown && /\/join\/[A-Za-z0-9_-]{10,}$/.test(scanned), scanned ? "" : "nothing could be read from it");
    const averyCtx = await browser.newContext({ viewport: { width: 900, height: 700 }, hasTouch: true, isMobile: true });
    const avery = await enter(averyCtx, scanned || shown);
    const who = await avery.evaluate(() => fetch("/api/me").then((r) => r.json()));
    check("whoever scans it is signed in as the person invited, and the story knows her name", who.profile.name === "Avery" && !who.admin && /^There you are, Avery\./.test(await avery.textContent("#dialog-text")), who.profile.name);
    const fits = await dad.evaluate(() => { const r = document.querySelector("#qr .card").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
    check("the whole code fits on a phone held upright", fits);
    await dad.tap("#qr-close");
    check("and she is on the list from then on", await until(dad, () => /Avery/.test(document.getElementById("people-list").textContent), null, 5000));
    const empty = await dad.evaluate(() => fetch("/api/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "  " }) }).then((r) => r.status));
    check("an invite needs a name", empty === 400, `status ${empty}`);

    // ---- managing who can play: rename, turn off, turn back on ----
    const rowOf = (name) => dad.locator(`#people-list .person[data-name="${name}"]`);
    await rowOf("Cousin Max").getByText("Rename").tap();
    await rowOf("Cousin Max").locator("input").fill("Max");
    await rowOf("Cousin Max").getByText("Save").tap();
    check("renaming someone who is playing changes their name for everyone, at once", await until(page, () => window.__wesley.debug().others.some((o) => o.name === "Max"), null, 6000) && await until(dad, () => !!document.querySelector('#people-list .person[data-name="Max"]'), null, 5000));
    const maxMe = await max.evaluate(() => fetch("/api/me").then((r) => r.json()));
    check("and it is kept", maxMe.profile.name === "Max", maxMe.profile.name);
    await rowOf("Avery").getByText("Turn off").tap();
    check("turning a link off asks first, and says what it does", /Turn off Avery's link\? .*signed out.*kept/.test(await rowOf("Avery").textContent()));
    await rowOf("Avery").getByText("Turn it off").tap();
    await until(dad, () => !!document.querySelector('#people-list .person.off[data-name="Avery"]'), null, 5000);
    const shutOut = await avery.evaluate(() => fetch("/api/me").then((r) => r.status));
    check("a link that is turned off lets nobody in", shutOut === 401, `status ${shutOut}`);
    await rowOf("Avery").getByText("Turn back on").tap();
    await until(dad, () => !!document.querySelector('#people-list .person:not(.off)[data-name="Avery"]'), null, 5000);
    const backIn = await avery.evaluate(() => fetch("/api/me").then((r) => r.json()));
    check("and turned back on, the same device is in again with its progress", backIn.profile?.name === "Avery");
    check("nobody is offered a way to turn off their own link", (await rowOf("Dad").getByText("Turn off").count()) === 0 && (await dad.evaluate(() => fetch("/api/invites").then((r) => r.json()).then((d) => fetch(`/api/invites/${d.people.find((p) => p.you).token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ off: true }) })).then((r) => r.status))) === 400);
    const kidTries = await page.evaluate(() => fetch("/api/invites/aaaaaaaaaaaaaaaaaaaaaaaa", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ off: true }) }).then((r) => r.status));
    check("a player without admin rights can turn nothing off", kidTries === 403, `status ${kidTries}`);

    // ---- deleting someone for good: only a link that is already off ----
    const liveDelete = await dad.evaluate(() => fetch("/api/invites").then((r) => r.json()).then((d) => fetch(`/api/invites/${d.people.find((p) => p.name === "Avery").token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gone: true }) })).then((r) => r.status));
    check("a link that is on cannot be deleted, and has no button for it", liveDelete === 400 && (await rowOf("Avery").getByText("Delete").count()) === 0, `status ${liveDelete}`);
    await rowOf("Avery").getByText("Turn off").tap();
    await rowOf("Avery").getByText("Turn it off").tap();
    await until(dad, () => !!document.querySelector('#people-list .person.off[data-name="Avery"]'), null, 5000);
    await rowOf("Avery").getByText("Delete", { exact: true }).tap();
    check("deleting asks first, and says it cannot be undone", /Delete Avery for good\? .*erased.*cannot be undone/.test(await rowOf("Avery").textContent()));
    await shot(dad, "17a-delete");
    await rowOf("Avery").getByText("Delete for good").tap();
    check("then she is gone from the list", await until(dad, () => !document.querySelector('#people-list .person[data-name="Avery"]') && !!document.querySelector('#people-list .person[data-name="Wesley"]'), null, 5000));
    const gone = await avery.evaluate(() => fetch("/api/me").then((r) => r.status));
    const left = fs.readdirSync(`${s.data}/players`).map((f) => JSON.parse(fs.readFileSync(`${s.data}/players/${f}`, "utf8")).name);
    check("and from the box: her link, her device and her progress", gone === 401 && !left.includes("Avery") && left.includes("Wesley"), `status ${gone}; kept ${left.join(", ")}`);

    // ---- anyone can change their own name, at the top of the Atlas ----
    await dad.tap("#invite-close");
    await dad.tap("#tool-atlas");
    const nameBox = await dad.locator("#me-name").boundingBox();
    check("the Atlas opens with his own name, ready to change", !!nameBox && nameBox.y < 300 && (await dad.inputValue("#me-name")) === "Dad");
    await dad.fill("#me-name", "Uncle Felix");
    await dad.locator("#me-name").press("Enter");
    await dad.locator("#me-name").blur();
    let renamed = false;
    for (let i = 0; i < 30 && !renamed; i++) {
      renamed = await dad.evaluate(() => fetch("/api/invites").then((r) => r.json()).then((d) => d.people.some((p) => p.you && p.name === "Uncle Felix")));
      if (!renamed) await sleep(300);
    }
    check("he is who he says he is from then on", renamed);
    await shot(dad, "17-your-name");
    await dad.tap("#atlas-close");
    await dad.tap("#tool-invite");
    await until(dad, () => !!document.querySelector('#people-list .person[data-name="Uncle Felix"]'), null, 5000);
    await shot(dad, "18-who-can-play");
    await averyCtx.close();
    await dadCtx.close();
  }

  // ---- an iPhone: Safari's engine, a phone's screen, real touches ----
  {
    const { devices } = await import("playwright");
    const safari = await launch("webkit");
    try {
      const ctx = await safari.newContext({ ...devices["iPhone 15 Pro Max"] });
      const phone = await enter(ctx, s.invite("Sara"));
      check("on an iPhone the game opens with its film, and the film really plays", phone.film.active && phone.film.at > 0.3 && phone.film.length > 8, JSON.stringify(phone.film));
      for (let i = 0; i < 6; i++) { await sleep(250); await phone.locator("#dialog-choices button").first().tap({ timeout: 600 }).catch(() => {}); }
      await sleep(600);
      const box = async (id) => phone.locator(`#${id}`).boundingBox();
      const [stick, sword, bow, dash] = [await box("stick"), await box("btn-sword"), await box("btn-bow"), await box("btn-dash")];
      const tall = phone.viewportSize().height;
      check("on an iPhone the stick and the three buttons are on the screen, clear of the bottom edge", [stick, sword, bow, dash].every((b) => b && b.x >= 0 && b.y >= 0 && b.y + b.height <= tall - 40), JSON.stringify([stick, sword].map((b) => b && Math.round(tall - b.y - b.height))));
      // the button for whatever is next to him sits above the thumbs, not somewhere else on the screen
      const act = await phone.locator("#act").boundingBox();
      check("the action button is low on the screen, above the thumb controls", !act || (act.y > tall * 0.55 && act.y + act.height < tall), act ? `top ${Math.round(act.y)} of ${tall}` : "not showing");
      await phone.touchscreen.tap(sword.x + sword.width / 2, sword.y + sword.height / 2);
      let swung = false;
      for (let i = 0; i < 12 && !swung; i++) { swung = await phone.evaluate(() => window.__wesley.debug().me.swing > 0); await sleep(20); }
      check("a touch on the sword swings it", swung);
      const from = (await dbg(phone)).me;
      await phone.evaluate(([cx, cy]) => {
        const el = document.getElementById("stick");
        const ev = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: x, clientY: y, bubbles: true, isPrimary: true }));
        el.setPointerCapture = () => {};
        ev("pointerdown", cx, cy);
        ev("pointermove", cx + 50, cy);
        window.__lift = () => ev("pointerup", cx + 50, cy);
      }, [stick.x + stick.width / 2, stick.y + stick.height / 2]);
      await sleep(800);
      await phone.evaluate(() => window.__lift());
      const to = (await dbg(phone)).me;
      check("a thumb held on the stick walks him", Math.hypot(to.x - from.x, to.z - from.z) > 2.5, `${Math.hypot(to.x - from.x, to.z - from.z).toFixed(1)} steps`);
      await shot(phone, "19-iphone");
      check("no errors in Safari's engine", phone.errors.length === 0, phone.errors.slice(0, 3).join(" | "));
    } finally {
      await safari.close();
    }
  }

  // ---- the tile world: a floating island for every square, solved one at a time ----
  {
    const tiles = await browser.newPage();
    tiles.on("console", (m) => { if (m.type() === "error") page.errors.push(`tiles: ${m.text()}`); });
    tiles.on("pageerror", (e) => page.errors.push(`tiles: ${e}`));
    await tiles.goto(`${s.url}/rustwater/tiles/`);
    // clear any saved progress so the proof starts fresh
    await tiles.evaluate(() => localStorage.removeItem("rustwater.tiles"));
    await tiles.reload();
    await tiles.waitForFunction(() => window.__tiles, null, { timeout: 20000 });
    await sleep(800);
    const t0 = await tiles.evaluate(() => window.__tiles.state());
    check("the tile world opens with one solved tile", t0.solved.length === 1 && t0.solved[0] === "0,0", JSON.stringify(t0.solved));
    // solve a neighbouring tile from the debug API
    await tiles.evaluate(() => window.__tiles.solve(1, 0));
    await sleep(1200);
    const t1 = await tiles.evaluate(() => window.__tiles.state());
    check("solving a tile stores it and loads its neighbours", t1.solved.length === 2 && t1.cells >= 12, `solved=${t1.solved.length} cells=${t1.cells}`);
    // walk with the keyboard
    const before = await tiles.evaluate(() => ({ x: +window.__tiles.state().boy.x, z: +window.__tiles.state().boy.z }));
    await tiles.keyboard.down("ArrowUp"); await sleep(1000); await tiles.keyboard.up("ArrowUp");
    const after = await tiles.evaluate(() => ({ x: +window.__tiles.state().boy.x, z: +window.__tiles.state().boy.z }));
    check("arrow keys walk the boy on a tile", Math.hypot(after.x - before.x, after.z - before.z) >= 1.5, `moved ${Math.hypot(after.x - before.x, after.z - before.z).toFixed(1)}`);
    await shot(tiles, "tiles");
    await tiles.close();
  }

  // ---- a revoked link ----
  s.admin("revoke", "Max");
  check("revoking a link ends that person's game while they are playing",
    await until(max, () => /invite link/.test(document.getElementById("cover-text").textContent) && !document.getElementById("cover").classList.contains("gone"), null, 25000));
  await max.reload();
  await max.waitForFunction(() => /invite link/.test(document.getElementById("cover-text").textContent), null, { timeout: 10000 }).catch(() => {});
  check("revoking a link locks that person out", /invite link/.test(await max.textContent("#cover-text")));

  check("no errors in either browser", page.errors.length + max.errors.length === 0, [...page.errors, ...max.errors].slice(0, 3).join(" | "));
} catch (e) {
  check("the proof ran to the end", false, `${e.message.split("\n")[0]} ${(e.stack ?? "").split("\n").filter((l) => /proof\.mjs/.test(l)).slice(0, 2).join(" ").trim()}`);
} finally {
  clearTimeout(deadline);
  await browser.close();
  s.stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} held${failed.length ? `; FAILED: ${failed.map((f) => f.name).join("; ")}` : ""}`);
process.exit(failed.length ? 1 : 0);
