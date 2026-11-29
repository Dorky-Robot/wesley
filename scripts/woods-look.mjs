// Walks the painted road in a muted browser against a server already running, and saves pictures.
//   node scripts/woods-look.mjs http://127.0.0.1:3499 /tmp/out
import { launch } from "./browser.mjs";
const [base = "http://127.0.0.1:3499", out = "/tmp"] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await launch();
try {
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  pg.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  pg.on("pageerror", (e) => errs.push(String(e)));
  await pg.goto(base + "/rustwater/woods/");
  await pg.waitForFunction(() => window.__woods, null, { timeout: 20000 });
  await sleep(3000);
  await pg.screenshot({ path: `${out}/woods-1.png` });
  // the diffusion filter, off and then full up, at the same spot
  await pg.evaluate(() => window.__woods.soften(0));
  await sleep(4500);
  await pg.screenshot({ path: `${out}/woods-soft-0.png` });
  await pg.evaluate(() => window.__woods.soften(1));
  await sleep(4500);
  await pg.screenshot({ path: `${out}/woods-soft-1.png` });
  await pg.evaluate(() => window.__woods.soften(null));
  const start = await pg.evaluate(() => window.__woods.state());
  // take hold and walk off to the right, among the trees
  await pg.mouse.move(640, 500);
  await pg.mouse.down();
  await pg.mouse.move(760, 420, { steps: 6 });
  await sleep(5000);
  await pg.screenshot({ path: `${out}/woods-2.png` });
  await pg.mouse.move(560, 400, { steps: 6 });
  await sleep(4000);
  await pg.mouse.up();
  await sleep(600);
  await pg.screenshot({ path: `${out}/woods-3.png` });
  const s = await pg.evaluate(() => window.__woods.state());
  console.log("moved", (s.x - start.x).toFixed(1), "m to the right overall");
  const ms = await pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
  console.log("walked", s.walked.toFixed(1), "m; strokes", s.strokes, "trees", s.trees, "; frame", ms.toFixed(1), "ms; errors", JSON.stringify(errs).slice(0, 600));
} finally {
  await b.close();
}
