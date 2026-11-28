import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Profile, cleanName, newProfile } from "../shared/protocol";

// Small facts are small files: one per player, one per invite, one per
// signed-in device. `ls` lists them, `cat` reads them.

export interface Invite {
  token: string;
  name: string;
  player: string;
  made: string;
  revoked: boolean;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const id = (bytes: number) => randomBytes(bytes).toString("base64url");

export class Store {
  constructor(readonly dir: string) {
    for (const d of ["players", "invites", "sessions"]) mkdirSync(join(dir, d), { recursive: true, mode: 0o700 });
  }

  private read<T>(kind: string, name: string): T | null {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(name)) return null;
    const file = join(this.dir, kind, `${name}.json`);
    if (!existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as T;
    } catch {
      return null;
    }
  }

  private write(kind: string, name: string, value: unknown): void {
    const file = join(this.dir, kind, `${name}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
    renameSync(tmp, file);
  }

  // ---- invites: a link stands for one person, on as many devices as they open it on ----

  invite(name: string): Invite {
    const player = newProfile(id(9), cleanName(name));
    // each new person starts in a different cloak, so friends can tell each other apart
    const hues = [0.58, 0.0, 0.33, 0.14, 0.88, 0.48, 0.08, 0.72];
    player.hue = hues[this.invites().length % hues.length]!;
    this.saveProfile(player);
    const inv: Invite = { token: id(18), name: player.name, player: player.id, made: new Date().toISOString(), revoked: false };
    this.write("invites", inv.token, inv);
    return inv;
  }

  invites(): Invite[] {
    return readdirSync(join(this.dir, "invites"))
      .filter((f) => f.endsWith(".json"))
      .map((f) => this.read<Invite>("invites", f.slice(0, -5))!)
      .filter(Boolean)
      .sort((a, b) => a.made.localeCompare(b.made));
  }

  findInvite(token: string): Invite | null {
    const inv = this.read<Invite>("invites", token);
    return inv && !inv.revoked ? inv : null;
  }

  /** Revoking a link also signs out every device that used it. */
  revoke(nameOrToken: string): Invite[] {
    const hit = this.invites().filter((i) => !i.revoked && (i.token.startsWith(nameOrToken) || i.name.toLowerCase() === nameOrToken.toLowerCase()));
    for (const inv of hit) this.write("invites", inv.token, { ...inv, revoked: true });
    return hit;
  }

  // ---- sessions: the cookie holds a secret, the disk only its hash ----

  signIn(inv: Invite): string {
    const secret = id(32);
    this.write("sessions", sha(secret), { player: inv.player, invite: inv.token, made: new Date().toISOString() });
    return secret;
  }

  playerFor(secret: string | undefined): Profile | null {
    if (!secret || secret.length > 100) return null;
    const s = this.read<{ player: string; invite: string }>("sessions", sha(secret));
    if (!s || !this.findInvite(s.invite)) return null;
    return this.profile(s.player);
  }

  // ---- profiles ----

  profile(playerId: string): Profile | null {
    const p = this.read<Profile>("players", playerId);
    return p ? { ...newProfile(p.id, p.name), ...p } : null;
  }

  saveProfile(p: Profile): void {
    this.write("players", p.id, p);
  }
}
