// Opens chapter one at each of its steps in a muted browser against a server already running, and
// saves a picture of each.   node scripts/chapter-look.mjs http://127.0.0.1:3499 /tmp/out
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
  const open = async (step) => {
    await pg.goto(`${base}/rustwater/yard/?step=${step}`);
    await pg.waitForFunction(() => window.__yard && window.__story && document.body.classList.contains("ready"), null, { timeout: 20000 });
    await sleep(2200);
  };
  await open(0);
  await pg.screenshot({ path: `${out}/c1-0-film.png` });
  for (let k = 0; k < 7; k++) { await pg.keyboard.press("Space"); await sleep(250); }
  await sleep(1200);
  await pg.screenshot({ path: `${out}/c1-0-film-b.png` });
  await open(1);
  await sleep(1500);
  await pg.screenshot({ path: `${out}/c1-1-hunt.png` });
  await open(5);
  await pg.keyboard.down("ArrowLeft"); await pg.keyboard.down("ArrowDown"); await sleep(2300); await pg.keyboard.up("ArrowLeft"); await pg.keyboard.up("ArrowDown");
  await sleep(600);
  await pg.screenshot({ path: `${out}/c1-5-carry.png` });
  await open(7);
  await pg.keyboard.down("ArrowUp"); await sleep(1500); await pg.keyboard.up("ArrowUp");
  await pg.screenshot({ path: `${out}/c1-7-drive.png` });
  await open(8);
  await sleep(2600);
  await pg.keyboard.press("Space");
  await sleep(1400);
  await pg.screenshot({ path: `${out}/c1-8-quiet.png` });
  // play the fight through, taking the bigger pile each time
  for (let k = 0; k < 400; k++) {
    const st = await pg.evaluate(() => { const f = window.__fight.state(); if (f.phase === "quiet") window.__fight.take(window.__fight.bigger()); return { ...f, hidden: document.getElementById("fight").hidden, hand: !document.getElementById("fight-hand").hidden }; });
    if (st.hidden) break;
    if (st.hand) await pg.keyboard.press("Space");
    await sleep(260);
  }
  await sleep(1500);
  await pg.screenshot({ path: `${out}/c1-9-end.png` });
  console.log("step now", await pg.evaluate(() => window.__story.step()), "errors", JSON.stringify(errs).slice(0, 500));
} finally {
  await b.close();
}
