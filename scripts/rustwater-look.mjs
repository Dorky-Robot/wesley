// Plays the workbench (film, then the gears) in a muted browser against a server already running,
// and saves pictures of it to look at.   node scripts/rustwater-look.mjs http://127.0.0.1:3499 /tmp/out
import { launch } from "./browser.mjs";
const [base = "http://127.0.0.1:3499", out = "/tmp"] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch();
try {
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "/rustwater/");
  await pg.waitForFunction(() => window.__rustwater, null, { timeout: 20000 });
  await sleep(2600);
  await pg.screenshot({ path: `${out}/rw-1-film-start.png` });
  await sleep(2400);
  await pg.screenshot({ path: `${out}/rw-2-film-mid.png` });
  await pg.waitForFunction(() => window.__rustwater.state().phase === "play", null, { timeout: 15000 });
  await sleep(1800);
  await pg.screenshot({ path: `${out}/rw-3-play.png` });
  let s = await pg.evaluate(() => window.__rustwater.state());
  const c = s.small, r = 46;
  const turn = async (n) => { for (let k = 0; k <= 40 * n; k++) { const a = (k / 40) * 2 * Math.PI; await pg.mouse.move(c.x + r * Math.cos(a), c.y + r * Math.sin(a)); } };
  await pg.mouse.move(c.x + r, c.y);
  await pg.mouse.down();
  await turn(1);
  s = await pg.evaluate(() => window.__rustwater.state());
  console.log("after one turn:", s.phase, s.turned.toFixed(2));
  await turn(2.05);
  await pg.mouse.up();
  await sleep(4200);
  s = await pg.evaluate(() => window.__rustwater.state());
  console.log("after three:", s.phase, s.turned.toFixed(2), "wrench up", s.wrench.toFixed(3));
  await pg.screenshot({ path: `${out}/rw-4-lift.png` });
  // how long a frame takes on this box's graphics chip
  const ms = await pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
  console.log("frame", ms.toFixed(1), "ms; errors", JSON.stringify(errs));
} finally {
  await b.close();
}
