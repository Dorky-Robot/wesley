import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { stage } from "./stage.mjs";

// The proof: a throwaway copy of the game, played through a real (muted)
// browser the way a person plays it. Signs in by invite link, solves one of
// every kind of challenge with keys, opens the gate, fights a Murk, meets a
// second player, chats, turns a camera on, plays with no connection, and is
// locked out when the link is revoked. Exit 0 only if every step held.
//
//   npm run proof              # everything
//   npm run proof -- shots     # also keep screenshots in ./proof-shots

const shots = process.argv.includes("shots");
if (shots) mkdirSync("proof-shots", { recursive: true });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const s = await stage();
const browser = await launch();
const deadline = setTimeout(() => {
  console.log("FAIL  the proof ran out of time");
  process.exit(1);
}, 280_000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Walk the body somewhere in steps the room accepts, going around sites that are not the destination. */
const walk = (page, x, z, into = -1) => page.evaluate(async ([x, z, into]) => {
  const g = window.__wesley;
  for (let i = 0; i < 400; i++) {
    const dx = x - g.me.x, dz = z - g.me.z, d = Math.hypot(dx, dz);
    if (d < 0.15) break;
    const step = Math.min(d, 5);
    let nx = g.me.x + (dx / d) * step, nz = g.me.z + (dz / d) * step;
    for (const site of g.debug().sites) {
      if (site.index === into) continue;
      const ox = nx - site.x, oz = nz - site.z, od = Math.hypot(ox, oz);
      if (od < 15.5) { nx = site.x + (ox / od) * 15.5 + (-oz / od) * 2.5; nz = site.z + (oz / od) * 15.5 + (ox / od) * 2.5; }
    }
    g.me.x = nx; g.me.z = nz;
    await new Promise((r) => setTimeout(r, 85));
  }
  await new Promise((r) => setTimeout(r, 200));
}, [x, z, into]);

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
const swing = async (page) => { await sleep(300); await page.keyboard.press("Space"); await sleep(160); };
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

  // ---- Wesley signs in and meets Quill ----
  const wes = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: shots ? 2 : 1 });
  const page = await enter(wes, s.invite("Wesley"));
  check("an invite link signs a device in and the island appears", (await dbg(page)).world.name === "Greenhollow");
  check("Quill tells the story on a first visit", await until(page, () => window.__wesley.debug().talking));
  await sleep(600);
  await shot(page, "1-quill");
  for (let i = 0; i < 4; i++) { await page.keyboard.press("Enter"); await sleep(180); }
  check("the story closes after its last line", !(await dbg(page)).talking);
  await sleep(3400);
  await shot(page, "2-village");

  // ---- the rune path (math) ----
  let st = await site(page, "stones");
  await walk(page, st.x, st.z + 9.6, st.index);
  st = await site(page, "stones");
  const rows = st.view.spec.rows;
  const tile = (c, r) => [st.x + (c - 1) * 2.6, st.z + (2 - r) * 2.6];
  await shot(page, "3-rune-path");
  await walk(page, ...tile((rows[0].correct + 1) % 3, 0), st.index);
  await sleep(400);
  const afterWrong = await dbg(page);
  check("a wrong stone breaks, explains why, and sends you back to the start",
    (await site(page, "stones")).view.state.broken.length === 1 && !(await page.isHidden("#say")) && Math.abs(afterWrong.me.z - (st.z + 9.6)) < 1.5,
    (await page.textContent("#say")).slice(0, 60));
  for (let r = 0; r < rows.length; r++) await walk(page, ...tile(rows[r].correct, r), st.index);
  await until(page, () => !document.getElementById("pagecard").hidden, null, 6000);
  check("the first page, wherever it is found, tells the story's first beat", /^Quill\s*A page! Look/.test(await page.textContent("#pagecard-story")));
  check("walking the right stones earns the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[st.key]);
  await walk(page, st.x, st.z + 15, st.index);

  // ---- the totem range (bow) ----
  let tg = await site(page, "targets");
  await walk(page, tg.x, tg.z + 6, tg.index);
  await shot(page, "4-totems");
  for (let round = 0; round < 3; round++) {
    tg = await site(page, "targets");
    const pick = tg.view.spec.rounds[round];
    const i = pick.correct;
    await face(page, tg.x + (i - 1.5) * 4.2, tg.z - 7.5 + Math.abs(i - 1.5) * 0.9);
    await shoot(page);
    await until(page, ([idx, r]) => { const v = window.__wesley.debug().sites[idx].view; return v.solved || v.state.round > r; }, [tg.index, round], 3000);
  }
  check("three arrows at the right totems earn the page", await dismissPage(page) && !!(await dbg(page)).profile.pages[tg.key]);
  await walk(page, tg.x, tg.z + 15, tg.index);

  // ---- the hall of light (sword on mirrors) ----
  let mr = await site(page, "mirrors");
  await walk(page, mr.x, mr.z + 11, mr.index);
  mr = await site(page, "mirrors");
  await shot(page, "5-mirrors");
  const goal = (() => {
    const spec = mr.view.spec;
    const hits = (orient) => {
      let { i, j, dx, dz } = spec.source;
      for (let n = 0; n < 80; n++) {
        i += dx; j += dz;
        if (i < 0 || j < 0 || i >= spec.n || j >= spec.n) return false;
        if (i === spec.crystal.i && j === spec.crystal.j) return true;
        const m = spec.mirrors.findIndex((mm) => mm.i === i && mm.j === j);
        if (m >= 0) [dx, dz] = orient[m] === 0 ? [-dz, -dx] : [dz, dx];
      }
      return false;
    };
    for (let mask = 0; mask < 1 << spec.mirrors.length; mask++) {
      const o = spec.mirrors.map((_, k) => (mask >> k) & 1);
      if (hits(o)) return o;
    }
  })();
  for (let k = 0; k < goal.length; k++) {
    const now = await site(page, "mirrors");
    if (now.view.solved || now.view.state.orient[k] === goal[k]) continue;
    const m = mr.view.spec.mirrors[k];
    const cx = mr.x + (m.i - 2) * 2.3, cz = mr.z + (m.j - 2) * 2.3;
    await walk(page, cx + 0.2, cz + 1.25, mr.index);
    await face(page, cx, cz);
    await swing(page);
    await sleep(350);
  }
  check("striking the mirrors bounces the light onto the crystal", await dismissPage(page) && !!(await dbg(page)).profile.pages[mr.key]);
  await walk(page, mr.x, mr.z + 15, mr.index);

  // ---- an Echo (history, by talking) ----
  let ec = await site(page, "echo");
  await walk(page, ec.x, ec.z - 0.6, ec.index);
  check("an Echo offers to talk when you come close", await until(page, () => !document.getElementById("act").hidden, null, 4000));
  await page.keyboard.press("e");
  await until(page, () => window.__wesley.debug().talking);
  ec = await site(page, "echo");
  const echo = ec.view.spec.echo;
  await shot(page, "6-echo");
  for (let i = 0; i < echo.intro.length; i++) { await sleep(200); await page.keyboard.press("Enter"); }
  await sleep(250);
  const q0 = echo.questions[0];
  await page.keyboard.press(String(((q0.correct + 1) % q0.choices.length) + 1));
  check("a wrong answer gets a kind correction, not a dead end",
    await until(page, (want) => document.getElementById("dialog-text").textContent === want, q0.replies[(q0.correct + 1) % q0.choices.length], 4000));
  await sleep(200);
  await page.keyboard.press("Enter");
  for (const q of echo.questions) {
    await sleep(300);
    await page.keyboard.press(String(q.correct + 1));
    await until(page, (want) => document.getElementById("dialog-text").textContent === want, q.replies[q.correct], 4000);
    await sleep(200);
    await page.keyboard.press("Enter");
  }
  check("helping the Echo remember earns their keepsake", await dismissPage(page) && (await dbg(page)).profile.pages[ec.key]?.title === echo.gift.name, echo.gift.name);
  await walk(page, ec.x, ec.z + 15, ec.index);

  // ---- the gray statue (art, mixing paint) ----
  let mx = await site(page, "mixing");
  await walk(page, mx.x, mx.z + 11.5, mx.index);
  mx = await site(page, "mixing");
  const paints = mx.view.spec.paints;
  const RECIPE = { orange: ["red", "yellow"], green: ["blue", "yellow"], purple: ["blue", "red"] };
  for (const round of mx.view.spec.rounds) {
    for (const paint of RECIPE[round.want]) {
      const a = Math.PI / 2 + (paints.indexOf(paint) / paints.length) * Math.PI * 2;
      await walk(page, mx.x + Math.cos(a) * 8.2, mx.z + Math.sin(a) * 8.2, mx.index);
      await walk(page, mx.x + Math.cos(a) * 4.5, mx.z + Math.sin(a) * 4.5, mx.index);
    }
    if (round === mx.view.spec.rounds[0]) await shot(page, "7-paint");
    await walk(page, mx.x, mx.z + 3.0, mx.index);
    await face(page, mx.x, mx.z);
    await swing(page);
    await sleep(400);
  }
  check("mixing the right paints gives the statue its colors back", await dismissPage(page) && !!(await dbg(page)).profile.pages[mx.key]);
  await walk(page, mx.x, mx.z + 15, mx.index);

  // ---- the gate ----
  let d = await dbg(page);
  check("five pages open the gate", d.profile.unlocked === 1 && Object.keys(d.profile.pages).length === 5);
  await page.keyboard.press("m");
  await sleep(500);
  await shot(page, "8-atlas");
  check("the Atlas keeps the story so far, in order", (await page.locator("#atlas-story p").count()) === 5 && /gate is waking up/.test(await page.locator("#atlas-story p").nth(4).textContent()));
  check("the Atlas lists the pages and what he is getting good at",
    (await page.locator("#atlas-pages .entry").count()) === 5 && (await page.locator("#atlas-skills .skill").count()) >= 3);
  await page.keyboard.press("Escape");
  await walk(page, d.world.gate.x, d.world.gate.z + 2.2);
  await until(page, () => !document.getElementById("act").hidden, null, 4000);
  await page.keyboard.press("e");
  await until(page, () => window.__wesley.debug().talking);
  await page.keyboard.press("1");
  check("the gate leads to the next island", await until(page, () => window.__wesley.debug().world.realm === 1, null, 15000), (await dbg(page)).world.name);
  check("a new island opens with its own chapter", await until(page, () => /Emberwood/.test(document.getElementById("dialog-text").textContent) && document.getElementById("dialog-where").textContent === "Wren's Trail", null, 6000));
  for (let i = 0; i < 2; i++) { await sleep(200); await page.keyboard.press("Enter"); }
  await sleep(3400);
  await shot(page, "9-next-island");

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
    if (i === 2) await shot(page, "10-murks");
    beaten = (await dbg(page)).profile.defeated > 0;
  }
  check("the sword beats a Murk", beaten);

  // ---- back home, and a friend arrives ----
  d = await dbg(page);
  await walk(page, d.world.gate.x, d.world.gate.z + 2.2);
  await until(page, () => !document.getElementById("act").hidden, null, 4000);
  await page.keyboard.press("e");
  await until(page, () => window.__wesley.debug().talking);
  await page.keyboard.press("1");
  check("the gate also leads back", await until(page, () => window.__wesley.debug().world.realm === 0, null, 15000));

  const maxCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, permissions: ["camera", "microphone"] });
  const max = await enter(maxCtx, s.invite("Cousin Max"));
  for (let i = 0; i < 4; i++) { await sleep(250); await max.locator("#dialog-choices button").first().tap().catch(() => {}); }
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
  await shot(page, "11-friend-on-camera");
  await shot(max, "12-tablet");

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
  check("offline he keeps his pages and plays alone", Object.keys(d.profile.pages).length === 5 && d.others.length === 0);
  let st2 = (await dbg(page)).sites.filter((x) => x.kind === "stones")[1];
  await walk(page, st2.x, st2.z + 9.6, st2.index);
  st2 = (await dbg(page)).sites.filter((x) => x.kind === "stones")[1];
  for (let r = 0; r < 5; r++) await walk(page, st2.x + (st2.view.spec.rows[r].correct - 1) * 2.6, st2.z + (2 - r) * 2.6, st2.index);
  check("a page can be earned with no connection", await dismissPage(page) && Object.keys((await dbg(page)).profile.pages).length === 6);
  await wes.setOffline(false);
  await page.reload();
  await page.waitForSelector("#cover-play:not([hidden])", { timeout: 15000 });
  const home = await page.evaluate(() => fetch("/api/me").then((r) => r.json()));
  check("and it comes home when the connection returns", Object.keys(home.profile.pages).length === 6);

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
