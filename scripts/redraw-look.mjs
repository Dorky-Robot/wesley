// Opens the Deep in each redraw in a muted browser, on a server of its own with scratch data, and saves pictures.
//   node scripts/redraw-look.mjs /tmp/out
// (Never while ship.sh is running its proof: the two would share the graphics chip.)
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./browser.mjs";
const out = process.argv[2] ?? "/tmp";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const data = mkdtempSync(join(tmpdir(), "wesley-look-"));
const env = { ...process.env, WESLEY_PORT: "3498", WESLEY_DATA: data };
const said = execFileSync("node", ["dist/admin.mjs", "invite", "Wesley"], { env, encoding: "utf8" });
const token = said.match(/join\/([A-Za-z0-9_-]+)/)?.[1];
if (!token) throw new Error("no invite link in: " + said);
const server = spawn("node", ["dist/server.mjs"], { env, stdio: "ignore" });
const base = "http://127.0.0.1:3498";
const b = await launch();
try {
  for (let i = 0; i < 40; i++) { if (await fetch(base + "/healthz").then((r) => r.ok).catch(() => false)) break; await sleep(250); }
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  pg.on("pageerror", (e) => errs.push(String(e)));
  const enter = async (url) => {
    await pg.goto(url);
    await pg.waitForSelector("#cover-play:not([hidden])", { timeout: 15000 });
    await pg.click("#cover-play");
    await pg.waitForFunction(() => window.__wesley?.debug().world, null, { timeout: 20000 });
    // past the opening film and whatever is said on coming in
    for (let k = 0, quiet = 0; k < 60 && quiet < 5; k++) {
      const d = await pg.evaluate(() => { const d = window.__wesley.debug(); return { film: d.film?.active, talking: d.talking }; });
      if (d.film || d.talking) { quiet = 0; await pg.keyboard.press("Enter"); } else quiet++;
      await sleep(220);
    }
    await sleep(1200);
  };
  await enter(`${base}/join/${token}`);
  for (let tier = 0; tier < 5; tier++) {
    await enter(`${base}/?redraw=${tier}`);
    await pg.keyboard.down("d"); await sleep(700); await pg.keyboard.up("d");
    await sleep(500);
    await pg.screenshot({ path: `${out}/redraw-${tier}.png` });
    const d = await pg.evaluate(() => window.__wesley.debug().redraw);
    const ms = await pg.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => (++n < 60 ? requestAnimationFrame(f) : res((performance.now() - t0) / 60)); requestAnimationFrame(f); }));
    console.log(JSON.stringify(d), "frame", ms.toFixed(1), "ms");
  }
  console.log("errors", JSON.stringify(errs).slice(0, 400));
} finally {
  await b.close();
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
