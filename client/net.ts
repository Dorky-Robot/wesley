import { Hub, type Session } from "../shared/hub";
import type { Pack } from "../shared/content";
import type { ClientMsg, Profile, ServerMsg } from "../shared/protocol";

// A link is how the game talks to a room. Online it is a WebSocket to the
// server. With no connection it is a room running inside this browser, on
// the same rules, with progress kept on the device until it can go home.

export interface Link {
  readonly online: boolean;
  send(msg: ClientMsg): void;
  tick(dt: number): void;
  close(): void;
}

const KEY = "wesley.profile";
const DIRTY = "wesley.offline-progress";

export function savedProfile(): { profile: Profile; seed: number } | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}
export function keepProfile(profile: Profile, seed: number): void {
  localStorage.setItem(KEY, JSON.stringify({ profile, seed }));
}
export function forgetProfile(): void {
  localStorage.removeItem(KEY);
  localStorage.removeItem(DIRTY);
}
export const hasOfflineProgress = () => localStorage.getItem(DIRTY) === "1";
export const clearOfflineProgress = () => localStorage.removeItem(DIRTY);

export type NetState = "open" | "lost" | "refused" | "elsewhere" | "full";

export function openOnline(onMsg: (m: ServerMsg) => void, onState: (state: NetState) => void): Link {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  const connect = () => {
    if (closed) return;
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    ws.onopen = () => {
      retry = 0;
      onState("open");
    };
    ws.onmessage = (e) => onMsg(JSON.parse(e.data as string) as ServerMsg);
    ws.onclose = async (e) => {
      if (closed) return;
      if (e.code === 4000 || e.code === 4001) {
        closed = true;
        return onState(e.code === 4000 ? "elsewhere" : "refused");
      }
      if (e.code === 1013) {
        onState("full");
        return void setTimeout(connect, 10_000);
      }
      onState("lost");
      // A refused sign-in looks like any other dropped socket, so ask before trying again.
      try {
        if ((await fetch("/api/me", { cache: "no-store" })).status === 401) {
          closed = true;
          return onState("refused");
        }
      } catch {
        /* no connection at all: keep trying */
      }
      retry = Math.min(retry + 1, 6);
      setTimeout(connect, 800 * retry);
    };
  };
  connect();
  return {
    online: true,
    send(msg) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    tick() {},
    close() {
      closed = true;
      ws?.close();
    },
  };
}

export function openLocal(profile: Profile, seed: number, pack: Pack, onMsg: (m: ServerMsg) => void): Link {
  const hub = new Hub(seed, pack, {
    save(p) {
      keepProfile(p, seed);
      localStorage.setItem(DIRTY, "1");
    },
  }, false);
  // Messages are handed over on the next turn, as they would be from a socket.
  const queue: ServerMsg[] = [];
  const session: Session | null = hub.connect(profile, (m) => {
    // Every change is kept at once: the tab may close a second after a page is earned.
    if (m.t === "profile") {
      keepProfile(m.profile, seed);
      localStorage.setItem(DIRTY, "1");
    }
    queue.push(structuredClone(m));
  });
  return {
    online: false,
    send(msg) {
      session?.handle(msg);
    },
    tick(dt) {
      hub.tick(dt);
      for (const m of queue.splice(0)) onMsg(m);
    },
    close() {
      session?.close();
    },
  };
}
