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

  /** where each player last stood, and when: a dropped connection comes back to the same spot */
  private lastAt = new Map<string, { realm: number; x: number; z: number; t: number }>();

  private sessions = new Map<string, { handle(msg: ClientMsg): void; close(): void; kick?: () => void; profile: Profile }>();

  /**
   * Give someone who is playing right now a new name, as if they had typed it themself: the room
   * tells everyone and keeps it. Returns false when they are not playing, and the caller saves it instead.
   */
  rename(playerId: string, name: string): boolean {
    const s = this.sessions.get(playerId);
    if (!s) return false;
    s.handle({ t: "look", name, hue: s.profile.hue });
    this.hooks.save(s.profile);
    return true;
  }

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
    // One adventure: whoever comes in joins the others where they are, even on a level he has not
    // reached himself (Felix, 2026-11-28: "when we're playing multiplayer we should be sharing the
    // same adventure"). Alone, he is where he left off.
    const own = Math.min(Math.max(0, profile.realm | 0), profile.unlocked);
    const party = this.busiest();
    // (a level that is full is never the one chosen for him: see `busiest`)
    let room = this.room(party ?? own);
    if (room.players.size >= ROOM_LIMIT) {
      send({ t: "full" });
      return null;
    }
    // back where he was, if he was here a moment ago (a dropped connection, a second device taking over)
    const was = this.lastAt.get(profile.id);
    room.join(profile, send, was && was.realm === room.realm && Date.now() - was.t < 120_000 ? was : undefined);
    let open = true;
    const session = {
      profile,
      kick,
      handle: (msg: ClientMsg) => {
        if (!open) return;
        if (msg.t === "travel") {
          const to = msg.realm | 0;
          // a level he has opened himself, or one a friend is already on: he may go with them
          const withFriend = (this.rooms.get(to)?.players.size ?? 0) > 0;
          if (to < 0 || to === room.realm || (to > profile.unlocked && !withFriend)) return;
          const next = this.room(to);
          if (next.players.size >= ROOM_LIMIT) return send({ t: "full" });
          // the ones left behind are told where he went, so they can follow
          room.notify({ t: "went", id: profile.id, name: profile.name, realm: to }, profile.id);
          room.leave(profile.id);
          this.lastAt.delete(profile.id); // a new level is entered by its stairs, not where he stood on the last one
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
        const at = room.where(profile.id);
        const now = Date.now();
        if (at) this.lastAt.set(profile.id, { realm: room.realm, ...at, t: now });
        // nobody is kept on this list for longer than it would be used
        for (const [id, was] of this.lastAt) if (now - was.t > 120_000) this.lastAt.delete(id);
        room.leave(profile.id);
        if (this.sessions.get(profile.id) === session) this.sessions.delete(profile.id);
      },
    };
    this.sessions.set(profile.id, session);
    return session;
  }

  /** The level with the most people on it, if anyone is playing: where a newcomer joins. */
  private busiest(): number | null {
    let best: number | null = null;
    let most = 0;
    for (const [realm, r] of this.rooms) {
      if (r.players.size > most && r.players.size < ROOM_LIMIT) {
        most = r.players.size;
        best = realm;
      }
    }
    return best;
  }

  /** End someone's game from this side, if they are playing: used when their link is deleted. */
  drop(playerId: string): void {
    this.sessions.get(playerId)?.close();
  }

  /** The freshest copy of someone's progress, if they are playing right now. */
  profileOf(playerId: string): Profile | null {
    return this.sessions.get(playerId)?.profile ?? null;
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
