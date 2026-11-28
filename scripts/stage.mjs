import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

// A throwaway copy of the game for a proof: its own port, its own empty data
// folder, gone when the proof ends, whether it passed, failed or was killed.

const freePort = () => new Promise((ok) => {
  const s = createServer();
  s.listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => ok(port));
  });
});

export async function stage() {
  const port = await freePort();
  const data = mkdtempSync(join(tmpdir(), "wesley-proof-"));
  const env = { ...process.env, WESLEY_PORT: String(port), WESLEY_DATA: data, WESLEY_URL: `http://127.0.0.1:${port}` };
  const server = spawn(process.execPath, ["dist/server.mjs"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const stop = () => {
    server.kill("SIGTERM");
    rmSync(data, { recursive: true, force: true });
  };
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { stop(); process.exit(1); });
  process.on("exit", stop);
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const admin = (...args) => execFileSync(process.execPath, ["dist/admin.mjs", ...args], { env, encoding: "utf8" }).trim();
  return {
    url: `http://127.0.0.1:${port}`,
    data,
    invite: (name) => admin("invite", name).replace(/^[^:]*: /, ""),
    admin,
    log: () => log,
    stop,
  };
}
