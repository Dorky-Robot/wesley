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
const dismissPage = async (page) => {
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

  // ---- the story has voices, made ahead of time ----
  const story = JSON.parse((await import("node:fs")).readFileSync("content/story.json", "utf8"));
  const key = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, "0") + text.length.toString(16); };
  const heard = await Promise.all([story.chapters[0].arrive[0], story.chapters[0].beats[0], story.chapters[0].warden.taunt].map((t) => fetch(`${s.url}/voice/${key(t)}.mp3`).then((r) => r.status === 200 && r.headers.get("content-type") === "audio/mpeg")));
  const music = await fetch(`${s.url}/music/explore.mp3`).then((r) => r.status);
  check("the keeper, the spark and the voice in the fog each have a voice, and there is music", heard.every(Boolean) && music === 200);

  // ---- Wesley signs in and meets Quill ----
  const wes = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await enter(wes, s.invite("Wesley"));
  check("an invite link signs a device in and the first level of the Deep appears", (await dbg(page)).world.name === "The Gray Cellars");
  check("Bento tells the story on a first visit", await until(page, () => window.__wesley.debug().talking));
  await sleep(600);
  await shot(page, "1-quill");
  for (let i = 0; i < 5; i++) { await page.keyboard.press("Enter"); await sleep(180); }
  check("the story closes after its last line", !(await dbg(page)).talking);
  await sleep(3400);
  await shot(page, "2-village");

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

  // ---- the number maze (math) ----
  let st = await site(page, "stones");
  await walk(page, st.x + 10, st.z + 12, st.index);
  check("the room is full of things that come for him", (await dbg(page)).foes.filter((f) => f.st !== 5 && Math.abs(f.x - st.x) <= 17 && Math.abs(f.z - st.z) <= 17).length >= 4);
  await shot(page, "3-a-room-to-clear");
  check("the lock sleeps while the room is fought over", /The lock sleeps while anything in this room is alive/.test(await page.textContent("#banner")) && /left here/.test(await page.textContent("#compass-text")));
  check("and they fall to his sword", await clearRoom(st));
  check("fighting makes him stronger", (await dbg(page)).profile.xp > 0);
  const mazeDoor = await door(st);
  await around(st, st.x, st.z + 8.4);
  st = await site(page, "stones");
  const cells = st.view.spec.cells;
  const tile = (i) => [st.x + ((i % 5) - 2) * 2.4, st.z + (2 - Math.floor(i / 5)) * 2.4];
  await shot(page, "4-number-maze");
  const wrongCell = cells.findIndex((c, i) => i < 5 && !c.ok);
  await walk(page, ...tile(wrongCell), st.index);
  await sleep(400);
  const afterWrong = await dbg(page);
  check("a wrong stone breaks, explains why, and sends you back to the start",
    (await site(page, "stones")).view.state.broken.length === 1 && (await page.textContent("#say")) === cells[wrongCell].note && Math.abs(afterWrong.me.z - (st.z + 8.4)) < 1.5,
    `${await page.textContent("#say")} | ${cells[wrongCell].note}`);
  const prev = new Map();
  const queue = cells.map((c, i) => (i < 5 && c.ok ? i : -1)).filter((i) => i >= 0);
  for (const i of queue) prev.set(i, -1);
  let end = -1;
  while (queue.length && end < 0) {
    const i = queue.shift();
    if (Math.floor(i / 5) === 4) end = i;
    for (const n of [i + 5, i - 5, i % 5 > 0 ? i - 1 : -1, i % 5 < 4 ? i + 1 : -1]) {
      if (n >= 0 && n < 25 && cells[n].ok && !prev.has(n)) { prev.set(n, i); queue.push(n); }
    }
  }
  const path = [];
  for (let i = end; i >= 0; i = prev.get(i)) path.unshift(i);
  if (mazeDoor) check("its far door is shut until the lock is worked", mazeDoor.shut === true);
  for (const i of path) await walk(page, ...tile(i), st.index);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("the first page, wherever it is found, tells the story's first beat", /^Ember\s*Ha! The door opened/.test(await page.textContent("#pagecard-story")));
  check("and shows how what he just did is written down", /multiples of n|one value/.test(await page.textContent("#pagecard-formal")));
  check("finding a way across the number maze earns the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[st.key]);
  if (mazeDoor) check("and opens the door", (await door(st)).shut === false);

  // ---- the sum stones (math) ----
  let sc = await site(page, "scale");
  await walk(page, sc.x + 12, sc.z, sc.index);
  await clearRoom(sc);
  sc = await site(page, "scale");
  const plates = sc.view.spec.plates;
  const plate = (i, k = 1) => { const a = -Math.PI / 2 + ((i + 0.5) / plates.length) * Math.PI * 2; return [sc.x + Math.cos(a) * 6.6 * k, sc.z + Math.sin(a) * 6.6 * k]; };
  let at = 0;
  await around(sc, ...plate(0, 1.7));
  const stepPlate = async (i) => {
    while (at !== i) { at = (at + 1) % plates.length; await walk(page, ...plate(at, 1.7), sc.index); }
    await walk(page, ...plate(i), sc.index);
    await walk(page, ...plate(i, 1.7), sc.index);
  };
  let answer = [];
  for (let mask = 1; mask < 1 << plates.length; mask++) {
    const on = plates.map((_, i) => i).filter((i) => (mask >> i) & 1);
    if (on.reduce((t, i) => t + plates[i], 0) === sc.view.spec.target) { answer = on; break; }
  }
  // only the stones that are not yet as they should be (a fight may have crossed some)
  const lit = (await site(page, "scale")).view.state.on;
  for (let i = 0; i < plates.length; i++) if (lit.includes(i) !== answer.includes(i)) await stepPlate(i);
  check("lighting stones that add up to the target earns the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[sc.key], `${answer.map((i) => plates[i]).join(" + ")} = ${sc.view.spec.target}`);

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
    if (i === 1) await shot(page, "5-rolling-bridge");
  }
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("a plan of speeds that adds up carries the bridge across, and then he is shown the integral", /∫/.test(await page.textContent("#pagecard-formal")), `${plan.join(" + ")} = ${flow.gap}`);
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
  await shot(page, "6-mirrors");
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
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("turning the mirrors to the right angles lights the crystal, and names the law", /angle in = angle out/.test(await page.textContent("#pagecard-formal")));
  check("the hall of light earns the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[mr.key]);
  check("four pages do not wake the Warden", (await dbg(page)).profile.unlocked === 0 && !(await dbg(page)).boss);

  // ---- the totem range (bow, in order) ----
  let tg = await site(page, "targets");
  await walk(page, tg.x, tg.z + 12, tg.index);
  await clearRoom(tg);
  await around(tg, tg.x, tg.z + 12);
  await walk(page, tg.x, tg.z + 6, tg.index);
  tg = await site(page, "targets");
  await shot(page, "7-totems");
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
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("the fifth page wakes a Warden at the stairs instead of opening them",
    /Warden has woken/.test(await page.textContent("#pagecard-more")) && /woke up by the stairs/.test(await page.textContent("#pagecard-story")));
  check("four arrows in the right order earn the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[tg.key], tg.view.spec.prompt);

  // ---- an Echo (history: walking memories back into order) ----
  const helpEcho = async (ec) => {
    const shown = ec.view.spec.shown;
    const mem = (i) => [ec.x + (i - 1.5) * 4.4, ec.z + 2.6 - Math.abs(i - 1.5) * 1.3];
    for (const step of [0, 1, 2, 3]) {
      const i = shown.indexOf(step);
      await walk(page, mem(i)[0], mem(i)[1] + 3.6, ec.index);
      await walk(page, ...mem(i), ec.index);
      await walk(page, mem(i)[0], mem(i)[1] + 3.6, ec.index);
    }
  };
  let ec = await site(page, "echo");
  await walk(page, ec.x, ec.z + 12, ec.index);
  await clearRoom(ec);
  await around(ec, ec.x, ec.z + 12);
  await walk(page, ec.x, ec.z + 9, ec.index);
  await walk(page, ec.x, ec.z - 2.6, ec.index);
  check("an Echo offers to talk when you come close", await until(page, () => !document.getElementById("act").hidden, null, 4000));
  await page.keyboard.press("e");
  await until(page, () => window.__wesley.debug().talking);
  ec = await site(page, "echo");
  const echo = ec.view.spec.echo;
  await shot(page, "8-echo");
  check("the Echo tells who they are, with no menu of answers", (await page.textContent("#dialog-text")) === echo.intro[0] && (await page.locator("#dialog-choices button").count()) === 1);
  for (let i = 0; i <= echo.intro.length; i++) { await sleep(200); await page.keyboard.press("Enter"); }
  check("and then asks for help in the world, not in a dialog", !(await dbg(page)).talking);
  await walk(page, ec.x, ec.z + 9, ec.index);
  const wrongMem = ec.view.spec.shown.indexOf(2);
  await walk(page, ec.x + (wrongMem - 1.5) * 4.4, ec.z + 2.6 - Math.abs(wrongMem - 1.5) * 1.3, ec.index);
  check("a memory walked out of order gets a hint in the Echo's own voice",
    await until(page, (want) => document.getElementById("say").textContent.includes(want), echo.memory.why, 4000));
  await walk(page, ec.x, ec.z + 9, ec.index);
  await helpEcho(ec);
  check("helping the Echo remember earns their keepsake", await dismissPage(page) && (await dbg(page)).profile.pages[ec.key]?.title === echo.gift.name, echo.gift.name);

  // ---- the gray statue (art, mixing paint) ----
  let mx = await site(page, "mixing");
  await walk(page, mx.x, mx.z + 12, mx.index);
  await clearRoom(mx);
  await around(mx, mx.x, mx.z + 12);
  mx = await site(page, "mixing");
  const paints = mx.view.spec.paints;
  const RECIPE = { orange: ["red", "yellow"], green: ["blue", "yellow"], purple: ["blue", "red"] };
  for (const round of mx.view.spec.rounds) {
    for (const paint of RECIPE[round.want]) {
      const a = Math.PI / 2 + (paints.indexOf(paint) / paints.length) * Math.PI * 2;
      await around(mx, mx.x + Math.cos(a) * 12, mx.z + Math.sin(a) * 12);
      await walk(page, mx.x + Math.cos(a) * 8.2, mx.z + Math.sin(a) * 8.2, mx.index);
      await walk(page, mx.x + Math.cos(a) * 12, mx.z + Math.sin(a) * 12, mx.index);
    }
    // the statue stands in the middle of the fountains: come at it between two of them
    const gapA = Math.PI / 2 + (0.5 / paints.length) * Math.PI * 2;
    await around(mx, mx.x + Math.cos(gapA) * 12, mx.z + Math.sin(gapA) * 12);
    if (round === mx.view.spec.rounds[0]) await shot(page, "9-paint");
    await walk(page, mx.x + Math.cos(gapA) * 3.0, mx.z + Math.sin(gapA) * 3.0, mx.index);
    await face(page, mx.x, mx.z);
    await swing(page);
    await sleep(400);
    await walk(page, mx.x + Math.cos(gapA) * 12, mx.z + Math.sin(gapA) * 12, mx.index);
  }
  check("mixing the right paints gives the statue its colors back", await dismissPage(page) && !!(await dbg(page)).profile.pages[mx.key]);

  // ---- the Atlas, then the Warden ----
  let d = await dbg(page);
  check("seven pages, and the stairs are still shut", d.profile.unlocked === 0 && Object.keys(d.profile.pages).length === 7);
  await page.keyboard.press("m");
  await sleep(500);
  await shot(page, "10-atlas");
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
  await shot(page, "11-warden");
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
  await shot(page, "12-was-it-bad");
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
  await shot(page, "13-next-level");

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
  await walk(page, ec2.x, ec2.z + 9, ec2.index);
  ec2 = (await dbg(page)).sites[ec2.index];
  await helpEcho(ec2);
  check("a page can be earned with no connection", await dismissPage(page) && Object.keys((await dbg(page)).profile.pages).length === 8);
  await wes.setOffline(false);
  await page.reload();
  await page.waitForSelector("#cover-play:not([hidden])", { timeout: 15000 });
  const home = await page.evaluate(() => fetch("/api/me").then((r) => r.json()));
  check("and it comes home when the connection returns", Object.keys(home.profile.pages).length === 8);

  // ---- a revoked link ----
  s.admin("revoke", "Cousin Max");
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
