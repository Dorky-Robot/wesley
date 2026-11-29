// When something breaks on a device nobody here can hold (a phone at a cousin's house), the browser
// says so to the server, which writes one line in its log. Without this, "it doesn't work" is all there
// is to go on. Only the error itself is sent, and not often.

let sent = 0;
let last = "";

export function report(e: unknown, where = ""): void {
  const err = e instanceof Error ? e : new Error(String(e));
  const what = `${err.name}: ${err.message}`;
  console.error(err);
  // the same fault every frame is one fault; and a browser that is falling apart is not a reason to flood home
  if (what === last || sent >= 12) return;
  last = what;
  sent++;
  const body = JSON.stringify({ what, where: where || (err.stack ?? "").split("\n").slice(0, 4).join(" | "), ua: navigator.userAgent });
  void fetch("/api/oops", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
}

export function watchForFaults(): void {
  addEventListener("error", (ev) => report(ev.error ?? ev.message, `${ev.filename}:${ev.lineno}`));
  addEventListener("unhandledrejection", (ev) => report(ev.reason, "a promise nobody caught"));
}
