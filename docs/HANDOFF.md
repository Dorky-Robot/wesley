# Handoff

What this is, how it is put together, and what to know before touching it. The project's
state (what is live, what is next, what waits on Felix) is `state/projects/wesley.md` in the
ecosystem log.

## What Felix asked for (2026-11-28)

"Let's restart wesley.felixflor.es but as new project. I want it to be a generative
adventure game like zelda but teaches his school stuff along the way in a non boring way.
Like it's adventure with sword fighting and now and arrow, but the problems he has to solve
either by traversing the universe or dialog would force him to learn about history, science,
art, and math. Make it using something like three.js so it looks like a really nice game
that you can play on the browser and install it as pwa. It would be nice to also make it
multiplayer with video, voice, and text chat"

Asked in the same session, he chose: **grades 3 to 4**; **invite links only** for who may
join; and **Claude writes quests ahead**, each checked before it enters the game, nothing
made up live in front of him.

The old game (`~/Projects/westley` on mac2019, no remote) was left as it is. This repo
shares no code with it. The game is its own design: an action adventure in the genre he
named, with its own world, characters and name.

## The shape

    shared/     the rules, run by both the server and an offline browser
      rng.ts          seeded random numbers and noise
      world.ts        generateWorld(seed, realm): heights, sites, camps, trees
      curriculum.ts   skills, mastery, and the math question makers
      content.ts      what a content pack is, and validatePack, its gate
      challenges.ts   the five ways of asking, as plain data and pure functions
      room.ts         one realm with people in it: Murks, challenges, drops, arrows
      hub.ts          one room per realm in use; moves a player through a gate
      protocol.ts     the messages, and a player's profile
    server/     http (static files, /join, /api), the socket, files on disk
    client/     three.js: engine/ draws, game/ plays, ui/ is the HUD, rtc/ is calls
    content/    packs: questions and Echoes for science, history and art
    scripts/    build, proof, ship, write-quests
    tests/      vitest: the rules, and every challenge played through a room

**One concept carries every lesson: a Challenge.** A site is a round stone floor with a spec
(what was generated) and a state (how far the players have got). Five ways of asking, each
of which can carry any skill:

| kind | what he does | first used for |
|---|---|---|
| stones | walks a path, stepping only on right answers | math |
| targets | shoots the totem with the right answer | math, science |
| mirrors | strikes mirrors to bounce light onto a crystal | science (reflection) |
| echo | helps a person from history remember, by talking | history, science, art |
| mixing | mixes paint on his blade for a gray statue | art (color) |

A wrong answer is cheap and always explains itself: a wrong stone breaks and sends him back
to the start of the path with the reason; an Echo corrects him in their own voice; fainting
only sends him back to the village with full hearts. Murks never enter a site or the village.

**It leans toward what he knows least.** A profile keeps right, wrong and streak per skill
(`math.multiply`, `sci.light`, `hist.egypt`…). Generators weight skills by need and pick a
level from mastery. A solved site rests, then asks something new, so nothing is ever
finished and nothing repeats exactly.

**Generated, in two senses.** Each island is built from `(seed, realm)`, the same on the
server and in every browser, so the land never travels over the network; five pages on an
island open the gate to the next one, without end. And content packs are written ahead by
Claude: `scripts/write-quests.ts` asks for a pack, refuses it unless `validatePack` passes,
has a second pass fact-check every item and drops what it doubts, and then a person reads
it. The server refuses a pack that fails the gate, loudly, at start.

**Who may play.** `wesley-admin invite "<name>"` makes a link for one person. Opening it
signs that device in (a cookie holding a secret; the disk holds only its hash). Revoking the
link signs its devices out. No link, no way in: the page says so and the socket refuses.

**Calls.** Video and voice go browser to browser (WebRTC, a mesh, up to eight in a room);
the server only passes the handshake. They start off. A friend's camera rides over their
character's head, and voices fade with distance. The only outside service is Cloudflare's
public STUN server; there is no TURN relay yet, so two players both behind strict networks
may not connect a call (the game itself still works).

**With no connection.** The service worker keeps the whole game on the device. The same room
runs inside the browser, progress is kept in localStorage, and it is merged at home (never
overwritten) the next time the game opens with a connection.

## The storyline

`content/story.json` is the whole tale, written once: a chapter for each of the first four
islands and one for every island after. Felix, 2026-11-28: "pregenerate entire quests
instead..let him explore freely but shape the narrative to follow our predetermined
storyline loosely". He may visit an island's places in any order. The story does not care
which place, only how many pages he has brought back: the first page tells the chapter's
first beat, the fifth opens the gate and turns the plot, the eighth closes the chapter. The
Atlas keeps "the story so far". `validateStory` (in a test) holds it to one beat per page.

## What it costs to run

Nothing, while he plays: no model is called by the server or the client, ever. The same
Felix message: "Lets make sure we're not blowing our budget with this game". The only model
use is `scripts/write-quests.ts`, run by a person, on Sonnet, a few calls per pack. Do not
run it on a timer and do not generate per player.

## Production

mac2019 (Felix, 2026-11-28, after the first release had gone to dorkyrobot1: "host this in
mac2019"), `~/Projects/humOS/wesley`: `releases/<sha>/`, `current` (a link), `data/`
(players, invites, sessions: one small file each), `backups/`. One launchd job,
`com.dorkyrobot.wesley`, runs `~/.local/bin/wesley` (Node's own build, named for the
service) on `127.0.0.1:3440`. The tunnel `mac2019-felixflor` sends wesley.felixflor.es
there. Log: `~/Library/Logs/wesley.log`.

`sh ship.sh` from main, on mac2019, is the only way it changes: tests, build, the browser
proof, copy the release, back up the data, switch, ask the new server who it is, switch
back if the answer is wrong, then check from outside.

## Traps

- **mac2019's firewall drops WebRTC between two headless browsers on its LAN address.** The
  proof's launcher lets calls run over loopback (`--allow-loopback-in-peer-connection`);
  without it the camera check hangs in ICE "checking" and looks like a bug in the game.
- **Palette colors are sRGB.** `rgb()` in `client/engine/gfx.ts` converts them; a color
  passed straight to three.js as linear looks washed out.
- **A room in the browser only speaks when ticked.** `Game.frame` ticks the link before it
  checks for a world, or an offline game waits forever for its own welcome.
- **mac2019 is a laptop on Wi-Fi.** When its lid closes or it runs out of battery the game
  is unreachable from outside; an installed copy still opens and plays offline, and progress
  comes home later. It has no signing certificate, so the program is signed ad hoc: keep the
  server on loopback there.
- **Under `set -o pipefail`, `codesign … | grep -q` reads as a failure** when grep closes
  the pipe early. `program.sh` reads the whole answer into a variable first.
- **Over Tailscale SSH a remote exit status always reads 0.** `ship.sh` (when given another box with WESLEY_BOX) reads the last line
  `on-box.sh` prints (`__ship=ok <sha>`), never the status.
- **Playwright is pinned to 1.57.0**, whose browsers are already on mac2019. A newer one
  wants a download.
- **Text on a totem is at most 22 characters, a prompt 90.** `validatePack` enforces it,
  because the text is painted on things in the world.
