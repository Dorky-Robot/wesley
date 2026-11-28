import { spawn } from "node:child_process";

// The server (rebuilt on change) and Vite, both on loopback, both stopped
// together when this stops. A dev sign-in: `WESLEY_DATA=.data node dist/admin.mjs invite Me`
// with WESLEY_URL=http://127.0.0.1:3441, then open the link.
const kids = [
  spawn("npx", ["tsx", "watch", "server/main.ts"], { stdio: "inherit", env: { ...process.env, WESLEY_WEB: "dist/web" } }),
  spawn("npx", ["vite"], { stdio: "inherit" }),
];
const stop = () => kids.forEach((k) => k.kill("SIGTERM"));
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "exit"]) process.on(sig, stop);
kids.forEach((k) => k.on("exit", () => { stop(); process.exit(); }));
