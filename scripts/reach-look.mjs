// Walks the model of the Reach in a muted browser against a server already running, and saves pictures.
//   node scripts/reach-look.mjs http://127.0.0.1:3499 /tmp/out
// (Never while ship.sh is running its proof: the two would share the graphics chip.)
import { launch } from "./browser.mjs";
const [base = "http://127.0.0.1:3499", out = "/tmp"] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch();
try {
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "/rustwater/reach/");
  await pg.waitForFunction(() => window.__reach && window.__reach.state().ready, null, { timeout: 40000 });
  await sleep(1500);
  await pg.screenshot({ path: `${out}/walk-1.png` });
  const frameMs = () => pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
  console.log("close by: frame", (await frameMs()).toFixed(1), "ms");
  // onto the near walkway and along it
  await pg.keyboard.down("ArrowUp"); await sleep(2500); await pg.keyboard.up("ArrowUp");
  await pg.screenshot({ path: `${out}/walk-2.png` });
  await pg.keyboard.down(" ");
  await sleep(2600);
  await pg.screenshot({ path: `${out}/walk-3-look.png` });
  console.log("looking: frame", (await frameMs()).toFixed(1), "ms");
  await pg.keyboard.up(" ");
  // the bare model, to set beside the drawn one
  await pg.goto(base + "/rustwater/reach/?plain");
  await pg.waitForFunction(() => window.__reach && window.__reach.state().ready, null, { timeout: 40000 });
  await sleep(1200);
  await pg.screenshot({ path: `${out}/walk-plain.png` });
  await pg.goto(base + "/rustwater/reach/");
  await pg.waitForFunction(() => window.__reach && window.__reach.state().ready, null, { timeout: 40000 });
  const s = await pg.evaluate(() => window.__reach.state());
  console.log(JSON.stringify({ ...s, x: Math.round(s.x), y: Math.round(s.y), z: +s.z.toFixed(1), walked: Math.round(s.walked) }), "errors", JSON.stringify(errs).slice(0, 400));
} finally {
  await b.close();
}
