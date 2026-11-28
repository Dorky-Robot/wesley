import type { Pack } from "./content";
import type { ClientMsg, Profile, ServerMsg } from "./protocol";
import { Room, type RoomHooks } from "./room";

// The hub holds one room per realm that has anyone in it, and moves a
// player from room to room when they step through a gate.

export const ROOM_LIMIT = 8;

export interface Session {
  handle(msg: ClientMsg): void;
  close(): void;
}

export class Hub {
  private rooms = new Map<number, Room>();

  constructor(readonly seed: number, private pack: Pack, private hooks: RoomHooks, private online: boolean) {}

  private room(realm: number): Room {
    let r = this.rooms.get(realm);
    if (!r) {
      r = new Room(this.seed, realm, this.pack, this.hooks, this.online);
      this.rooms.set(realm, r);
    }
    return r;
  }

  private sessions = new Map<string, { close(): void; kick?: () => void; profile: Profile }>();

  /**
   * `kick` is called when this player connects again from somewhere else, so
   * the old connection can be closed. The profile passed in may be older than
   * the one a live session holds; the live one wins.
   */
  connect(given: Profile, send: (msg: ServerMsg) => void, kick?: () => void): Session | null {
    // One player, one body: a new connection takes over, carrying the progress the old one held.
    const old = this.sessions.get(given.id);
    const profile = old?.profile ?? given;
    if (old) {
      old.close();
      old.kick?.();
    }
    const realm = Math.min(Math.max(0, profile.realm | 0), profile.unlocked);
    let room = this.room(realm);
    if (room.players.size >= ROOM_LIMIT) {
      send({ t: "full" });
      return null;
    }
    room.join(profile, send);
    let open = true;
    const session = {
      profile,
      kick,
      handle: (msg: ClientMsg) => {
        if (!open) return;
        if (msg.t === "travel") {
          const to = msg.realm | 0;
          if (to < 0 || to > profile.unlocked || to === room.realm) return;
          const next = this.room(to);
          if (next.players.size >= ROOM_LIMIT) return send({ t: "full" });
          room.leave(profile.id);
          room = next;
          room.join(profile, send);
          this.hooks.save(profile);
          return;
        }
        room.handle(profile.id, msg);
      },
      close: () => {
        if (!open) return;
        open = false;
        room.leave(profile.id);
        if (this.sessions.get(profile.id) === session) this.sessions.delete(profile.id);
      },
    };
    this.sessions.set(profile.id, session);
    return session;
  }

  tick(dt: number): void {
    for (const [realm, room] of this.rooms) {
      if (room.empty) this.rooms.delete(realm);
      else room.tick(dt);
    }
  }

  get population(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.players.size;
    return n;
  }
}
