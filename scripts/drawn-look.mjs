// Walks the road that is drawn by the program in a muted browser against a server already running,
// and saves pictures.   node scripts/drawn-look.mjs http://127.0.0.1:3499 /tmp/out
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
  await pg.goto(base + "/rustwater/drawn/");
  await pg.waitForFunction(() => window.__drawn, null, { timeout: 20000 });
  await sleep(3000);
  await pg.screenshot({ path: `${out}/drawn-1.png` });
  await pg.keyboard.down("ArrowRight");
  await pg.keyboard.down("ArrowUp");
  await sleep(3500);
  await pg.keyboard.up("ArrowUp");
  await sleep(1500);
  await pg.keyboard.up("ArrowRight");
  await sleep(500);
  await pg.screenshot({ path: `${out}/drawn-2.png` });
  const s = await pg.evaluate(() => window.__drawn.state());
  const ms = await pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
  console.log("at", s.x.toFixed(1), s.z.toFixed(1), "walked", s.walked.toFixed(1), "m; strokes", s.strokes, "trees", s.trees, "; frame", ms.toFixed(1), "ms; errors", JSON.stringify(errs).slice(0, 600));
} finally {
  await b.close();
}
