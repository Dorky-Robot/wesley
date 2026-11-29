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
  // walk him with the keys: right and down toward the buggy, then up the yard
  await pg.keyboard.down("ArrowRight");
  await pg.keyboard.down("ArrowDown");
  await sleep(1600);
  await pg.keyboard.up("ArrowDown");
  await sleep(700);
  await pg.keyboard.up("ArrowRight");
  await pg.screenshot({ path: `${out}/yard-2.png` });
  await pg.keyboard.down("a");
  await pg.keyboard.down("w");
  await sleep(2600);
  await pg.keyboard.up("a");
  await pg.keyboard.up("w");
  await pg.screenshot({ path: `${out}/yard-3.png` });
  const s = await pg.evaluate(() => window.__yard.state());
  const ms = await pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
  console.log("at", s.x.toFixed(0), s.y.toFixed(0), "walked", s.walked.toFixed(0), "dots; frame", ms.toFixed(1), "ms; errors", JSON.stringify(errs).slice(0, 500));
  // the road out, the second place
  await pg.goto(base + "/rustwater/yard/?mask#road");
  await pg.reload();
  await pg.waitForFunction(() => window.__yard && window.__yard.state().place === "road" && !window.__yard.state().busy, null, { timeout: 20000 });
  await sleep(2500);
  await pg.screenshot({ path: `${out}/road-mask.png` });
  await pg.keyboard.down("ArrowUp");
  await sleep(2600);
  await pg.keyboard.up("ArrowUp");
  await pg.keyboard.down("d");
  await sleep(1800);
  await pg.keyboard.up("d");
  await pg.screenshot({ path: `${out}/road-1.png` });
  console.log("on the road at", JSON.stringify(await pg.evaluate(() => { const s = window.__yard.state(); return [s.place, Math.round(s.x), Math.round(s.y)]; })));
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
