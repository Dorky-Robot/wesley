import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
  /**
   * May this person invite others from inside the game? It lives on the link, on the box, and never in
   * the profile: a profile comes back from the browser, and nobody may make themself a grown-up.
   */
  admin?: boolean;
  email?: string;
  pinHash?: string;
  pinSalt?: string;
}

/** how many links may be live at once: a family and its friends, not a crowd */
export const MAX_INVITES = 40;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
// a PIN has few possibilities, so a plain hash on a copied disk gives it away in a second
const slow = (pin: string, salt: string) => scryptSync(pin, salt, 32).toString("hex");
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

  /** Let someone invite others from inside the game, or stop letting them. */
  setAdmin(name: string, on: boolean): Invite[] {
    const hit = this.invites().filter((i) => !i.revoked && i.name.toLowerCase() === name.toLowerCase());
    for (const inv of hit) this.write("invites", inv.token, { ...inv, admin: on });
    return hit;
  }

  /** The link a signed-in device came in by. */
  inviteFor(secret: string | undefined): Invite | null {
    if (!secret || secret.length > 100) return null;
    const s = this.read<{ invite: string }>("sessions", sha(secret));
    return s ? this.findInvite(s.invite) : null;
  }

  /** A link by its token, on or off. */
  anyInvite(token: string): Invite | null {
    return this.read<Invite>("invites", token);
  }

  /**
   * Turn one link off or back on. Off signs out every device that used it, and while it is off nobody
   * can come in by it; the player's progress is kept, and turning it back on lets the same devices in.
   */
  setOff(token: string, off: boolean): Invite | null {
    const inv = this.anyInvite(token);
    if (!inv) return null;
    const next = { ...inv, revoked: off };
    this.write("invites", inv.token, next);
    return next;
  }

  /**
   * Delete a link for good: the link, every device signed in by it, and the player's progress, unless
   * another link still stands for the same player. Only a link that is already off can be deleted, so
   * it always takes two steps and the first one can be undone.
   */
  remove(token: string): Invite | null {
    const inv = this.anyInvite(token);
    if (!inv || !inv.revoked) return null;
    for (const f of readdirSync(join(this.dir, "sessions"))) {
      if (!f.endsWith(".json")) continue;
      if (this.read<{ invite: string }>("sessions", f.slice(0, -5))?.invite === inv.token) rmSync(join(this.dir, "sessions", f), { force: true });
    }
    rmSync(join(this.dir, "invites", `${inv.token}.json`), { force: true });
    if (!this.invites().some((i) => i.player === inv.player) && /^[A-Za-z0-9_-]{1,80}$/.test(inv.player)) rmSync(join(this.dir, "players", `${inv.player}.json`), { force: true });
    return inv;
  }

  /** The name a link is listed under. The player's own name is their profile's; `saveProfile` keeps the two the same. */
  private relabel(player: string, name: string): void {
    for (const inv of this.invites()) if (inv.player === player && inv.name !== name) this.write("invites", inv.token, { ...inv, name });
  }

  /** Revoking a link also signs out every device that used it. */
  revoke(nameOrToken: string): Invite[] {
    // a name, or at least the first six characters of a link: a short name must never match a token by accident
    const hit = this.invites().filter(
      (i) => !i.revoked && (i.name.toLowerCase() === nameOrToken.toLowerCase() || (nameOrToken.length >= 6 && i.token.startsWith(nameOrToken))),
    );
    for (const inv of hit) this.write("invites", inv.token, { ...inv, revoked: true });
    return hit;
  }

  setLogin(nameOrToken: string, email: string, pin: string): Invite[] {
    const lower = nameOrToken.toLowerCase();
    const hit = this.invites().filter(
      (i) => !i.revoked && (i.name.toLowerCase() === lower || (nameOrToken.length >= 6 && i.token.startsWith(nameOrToken))),
    );
    for (const inv of hit) {
      const pinSalt = id(16);
      this.write("invites", inv.token, { ...inv, email: email.toLowerCase(), pinSalt, pinHash: slow(pin, pinSalt) });
    }
    return hit;
  }

  loginByEmail(email: string, pin: string): Invite | null {
    const lower = email.toLowerCase();
    const inv = this.invites().find((i) => !i.revoked && i.email === lower);
    if (!inv?.pinHash || !inv.pinSalt) return null;
    const want = Buffer.from(inv.pinHash, "hex");
    const got = Buffer.from(slow(pin, inv.pinSalt), "hex");
    return want.length === got.length && timingSafeEqual(want, got) ? inv : null;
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

  /** Is this device still signed in? Asked again while someone plays, so a revoked link ends their game too. */
  stillWelcome(secret: string | undefined): boolean {
    if (!secret || secret.length > 100) return false;
    const s = this.read<{ invite: string }>("sessions", sha(secret));
    return !!s && !!this.findInvite(s.invite);
  }

  // ---- profiles ----

  profile(playerId: string): Profile | null {
    const p = this.read<Profile>("players", playerId);
    return p ? { ...newProfile(p.id, p.name), ...p } : null;
  }

  saveProfile(p: Profile): void {
    // someone who changes their name is listed under the new one
    const before = this.read<Profile>("players", p.id);
    this.write("players", p.id, p);
    if (before && before.name !== p.name) this.relabel(p.id, p.name);
  }
}
