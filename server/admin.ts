import { resolve } from "node:path";
import { Store } from "./store";
import { cleanName } from "../shared/protocol";

// Who may play is decided here, by whoever sits at the box:
//   wesley-admin invite "Cousin Max"     make a link for one person
//   wesley-admin list                    who has a link
//   wesley-admin revoke "Cousin Max"     turn a link off and sign its devices out
//   wesley-admin delete "Cousin Max"     erase a link that is off, with its player's progress, for good
//   wesley-admin admin "Dad"             let Dad invite people from inside the game, by QR code
//   wesley-admin admin "Dad" off         and stop letting him
//   wesley-admin rename "Dad" "Uncle Felix"   call someone by another name (while they are not playing:
//                                        a game in progress keeps its own copy; in the game, rename works at once)
//   wesley-admin set-login "Dad" dad@example.com 482916  set email and PIN so they can sign in without a link

const store = new Store(resolve(process.env.WESLEY_DATA ?? ".data"));
const base = (process.env.WESLEY_URL ?? "https://wesley.felixflor.es").replace(/\/$/, "");
const [cmd, ...rest] = process.argv.slice(2);
const arg = rest.join(" ").trim();

if (cmd === "invite" && arg) {
  const inv = store.invite(arg);
  console.log(`${inv.name}: ${base}/join/${inv.token}`);
} else if (cmd === "list") {
  for (const i of store.invites()) {
    const p = store.profile(i.player);
    const login = i.email ? `  email ${i.email}` : "";
    console.log(`${i.revoked ? "off" : "on "}  ${(i.name + (i.admin ? " (admin)" : "")).padEnd(16)} ${i.made.slice(0, 10)}  pages ${p ? Object.keys(p.pages).length : 0}  link ${i.token.slice(0, 6)}…${login}`);
  }
} else if (cmd === "revoke" && arg) {
  const hit = store.revoke(arg);
  console.log(hit.length ? `turned off: ${hit.map((i) => i.name).join(", ")}` : "no link matches");
} else if (cmd === "delete" && arg) {
  const off = store.invites().filter((i) => i.revoked && i.name.toLowerCase() === arg.toLowerCase());
  const live = store.invites().some((i) => !i.revoked && i.name.toLowerCase() === arg.toLowerCase());
  for (const inv of off) store.remove(inv.token);
  console.log(off.length ? `deleted for good: ${off.map((i) => i.name).join(", ")}` : live ? "that link is on: revoke it first, then delete it" : "no link by that name");
} else if (cmd === "admin" && arg) {
  const off = / off$/i.test(arg);
  const hit = store.setAdmin(arg.replace(/ off$/i, "").trim(), !off);
  console.log(hit.length ? `${hit.map((i) => i.name).join(", ")}: ${off ? "may no longer invite people" : "may now invite people from inside the game"}` : "no link by that name");
} else if (cmd === "rename" && rest.length === 2 && rest[1]!.trim()) {
  const hit = store.invites().filter((i) => i.name.toLowerCase() === rest[0]!.toLowerCase());
  for (const inv of hit) {
    const p = store.profile(inv.player);
    if (p) store.saveProfile({ ...p, name: cleanName(rest[1]), updated: Date.now() });
  }
  console.log(hit.length ? `${rest[0]} is now ${cleanName(rest[1])}` : "no link by that name");
} else if (cmd === "set-login" && rest.length >= 3) {
  const name = rest[0]!;
  const email = rest[1]!;
  const pin = rest.slice(2).join(" ");
  if (!email.includes("@")) { console.log("that does not look like an email"); process.exitCode = 2; }
  else if (pin.length < 6) { console.log("the PIN must be at least 6 characters"); process.exitCode = 2; }
  else {
    const hit = store.setLogin(name, email, pin);
    console.log(hit.length ? `${hit.map((i) => i.name).join(", ")}: can now sign in with ${email}` : "no link by that name");
  }
} else if (cmd === "progress" && arg) {
  const inv = store.invites().find((i) => i.name.toLowerCase() === arg.toLowerCase());
  const p = inv && store.profile(inv.player);
  if (!p) console.log("nobody by that name");
  else {
    console.log(`${p.name}: ${Object.keys(p.pages).length} pages, ${p.coins} coins, realm ${p.realm + 1}`);
    for (const [skill, r] of Object.entries(p.mastery).sort()) console.log(`  ${skill.padEnd(20)} right ${r.right}  wrong ${r.wrong}  streak ${r.streak}`);
  }
} else {
  console.log('usage: wesley-admin invite "<name>" | list | revoke "<name or link start>" | delete "<name>" | admin "<name>" [off] | rename "<name>" "<new name>" | set-login "<name>" <email> <pin> | progress "<name>"');
  process.exitCode = 2;
}
