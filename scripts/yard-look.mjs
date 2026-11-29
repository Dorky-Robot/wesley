// Walks the yard in a muted browser against a server already running, and saves pictures.
//   node scripts/yard-look.mjs http://127.0.0.1:3499 /tmp/out
import { launch } from "./browser.mjs";
const [base = "http://127.0.0.1:3499", out = "/tmp"] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch();
try {
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "/rustwater/yard/?mask");
  await pg.waitForFunction(() => window.__yard && document.body.classList.contains("ready"), null, { timeout: 20000 });
  await sleep(2500);
  await pg.screenshot({ path: `${out}/yard-mask.png` });
  await pg.goto(base + "/rustwater/yard/");
  await pg.waitForFunction(() => window.__yard && document.body.classList.contains("ready"), null, { timeout: 20000 });
  await sleep(2500);
  await pg.screenshot({ path: `${out}/yard-1.png` });
  const tap = async (x, y) => { const p = await pg.evaluate(([x, y]) => window.__yard.screen(x, y), [x, y]); await pg.mouse.click(p.x, p.y); };
  await tap(1180, 600); // down by the buggy
  await sleep(3200);
  await pg.screenshot({ path: `${out}/yard-2.png` });
  await tap(420, 520); // up the ramp
  await sleep(4500);
  await pg.screenshot({ path: `${out}/yard-3.png` });
  const s = await pg.evaluate(() => window.__yard.state());
  const ms = await pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
  console.log("at", s.x.toFixed(0), s.y.toFixed(0), "walked", s.walked.toFixed(0), "dots; frame", ms.toFixed(1), "ms; errors", JSON.stringify(errs).slice(0, 500));
  // the workshop door: step onto it and the nearer view opens
  const door = (await pg.evaluate(() => window.__yard.doors))[0];
  await tap(door.x, door.y);
  await pg.waitForURL((u) => u.pathname === "/rustwater/", { timeout: 15000 });
  console.log("the door led to", new URL(pg.url()).pathname);
  // a phone held upright
  const ph = await b.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const pp = await ph.newPage();
  await pp.goto(base + "/rustwater/yard/");
  await pp.waitForFunction(() => window.__yard && document.body.classList.contains("ready"), null, { timeout: 20000 });
  await sleep(2500);
  await pp.screenshot({ path: `${out}/yard-phone.png` });
} finally {
  await b.close();
}
