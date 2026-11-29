// Opens the tile world in a muted browser, walks around, solves one tile, and saves pictures.
//   node scripts/tiles-look.mjs http://127.0.0.1:3499 /tmp/out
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
  // clear previous progress so we start fresh
  await pg.goto(base + "/rustwater/tiles/");
  await pg.evaluate(() => localStorage.removeItem("rustwater.tiles"));
  await pg.reload();
  await pg.waitForFunction(() => window.__tiles, null, { timeout: 20000 });
  await sleep(1500);
  await pg.screenshot({ path: `${out}/tiles-start.png` });
  console.log("start:", JSON.stringify(await pg.evaluate(() => window.__tiles.state())));
  // walk to the right edge to trigger a challenge; ArrowRight in isometric goes diagonal,
  // so we need a few seconds at 5.5 m/s to cover 10m to the edge
  await pg.keyboard.down("ArrowRight"); await sleep(3200); await pg.keyboard.up("ArrowRight");
  await pg.screenshot({ path: `${out}/tiles-edge.png` });
  // solve the challenge by using the debug API to auto-solve the tile
  const hasChallenge = await pg.evaluate(() => !document.getElementById("task").hidden);
  if (hasChallenge) {
    await pg.screenshot({ path: `${out}/tiles-challenge.png` });
    console.log("challenge opened");
    // solve it: click the bigger pile three times (the debug state doesn't expose which
    // pile is bigger from outside, so we just solve the tile directly)
    await pg.evaluate(() => {
      const s = window.__tiles.state();
      if (s.challenge) window.__tiles.solve(s.challenge.i, s.challenge.j);
    });
    await sleep(600);
    // close the dialog
    await pg.click("#task-leave");
    await sleep(400);
  } else {
    // if no challenge, solve the nearest unsolved tile from debug
    console.log("no challenge dialog, solving (1,0) from debug");
    await pg.evaluate(() => window.__tiles.solve(1, 0));
    await sleep(600);
  }
  await sleep(800);
  await pg.screenshot({ path: `${out}/tiles-solved.png` });
  const s1 = await pg.evaluate(() => window.__tiles.state());
  console.log("after challenge:", JSON.stringify(s1));
  // walk around and take one more
  await pg.keyboard.down("ArrowUp"); await sleep(1800); await pg.keyboard.up("ArrowUp");
  await pg.screenshot({ path: `${out}/tiles-walk.png` });
  // measure frame time
  const frameMs = await pg.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60));
    requestAnimationFrame(f);
  }));
  console.log("frame:", frameMs.toFixed(1), "ms");
  const sf = await pg.evaluate(() => window.__tiles.state());
  console.log("final:", JSON.stringify(sf), "errors:", JSON.stringify(errs).slice(0, 400));
} finally {
  await b.close();
}
