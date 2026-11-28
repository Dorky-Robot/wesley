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
(what was generated) and a state (how far the players have got). After the first release
Felix said (2026-11-28, with a screenshot of an Echo's multiple-choice question): "its too
boring. i want it to feel like a fun game. with a really cool story line, but going through
the story line requires actual problem solving and reasoning that a 3rd grader should have."
So no challenge offers a menu of answers. Each is worked out, then done:

| kind | what he does | what it asks of him |
|---|---|---|
| stones | finds a way across a 5 by 5 number maze | which stones fit a rule (multiples of 6; "makes 24": 3×8, 30−6…), and a path |
| scale | lights stones whose numbers add up to exactly the target | adding, and trying another combination when he overshoots |
| targets | shoots four totems in order | smallest to largest (numbers, products, fractions); a life cycle, a food chain, a timeline, a value scale |
| mirrors | strikes mirrors to bounce light onto a crystal | where a beam goes when it reflects |
| echo | walks a person's four scattered memories back into order | what has to happen before what (making papyrus, an aqueduct, a fossil) |
| mixing | mixes paint on his blade for a gray statue | primary colors, tints, complements |

A wrong step is cheap and always explains itself: a wrong stone breaks and says what it
really makes; an Echo hints in their own voice; fainting only sends him back to the village
with full hearts. Murks never enter a site or the village.

**The Warden.** Five pages no longer open the gate: they wake the island's Warden (`stepBoss`
in `shared/room.ts`). Its shield asks a question (a generated math one, or a pick from the
packs) and orbs circle it, each carrying an answer. The right orb, by sword or arrow, drops
the shield and dazes it for seven seconds; three blows and the shield is back with a new
question; nine blows and it falls, which is what opens the gate. A wrong orb goes dark, he
is told why, and the Warden slams the ground. It cannot leave its gate.

**How it looks.** Felix: "the graphics is too crappy. i want it too look like
https://kevintngo.github.io/voidlight/". That reference was taken as a visual language, not
art to copy, and all of it is decided in `client/engine/gfx.ts`: an isometric camera; the
scene drawn about 400 lines tall and shown with hard pixels; night, with a pool of five point
lights moved each frame to whatever glows nearest (his lantern first); bloom; a last pass that
blurs toward the top and bottom of the screen, adds grain, and draws the Hush itself, a gray
mist that drains the color from the land and lifts around his lantern and every place he has
restored. Words he has to read are drawn on a second, sharp canvas (`gfx.label`).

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

## The storyline, and its voices

`content/story.json` is the whole tale, written once: a chapter for each of the first four
islands and one for every island after. Felix, 2026-11-28: "pregenerate entire quests
instead..let him explore freely but shape the narrative to follow our predetermined
storyline loosely", and then "a really cool story line". He may visit an island's places in
any order; the story only counts pages. The plot: the last Mapkeeper, Wren, did not get lost
in the Hush. She is hiding in it. She was so afraid of being wrong that she stopped asking
questions, and the Hush grew out of that. Three voices tell it: Quill at the village fire
(arriving), Ember, the spark in his lantern (every page), and the Gray Keeper, a voice in the
fog at each Warden, who turns out to be Wren. The last fight ends when she asks "Why?".

Every spoken line (the story, and each Echo's lines) is voiced ahead of time with ElevenLabs
by `scripts/voice.ts`, filed in `public/voice/` under a hash of its words; `client/voice.json`
lists what exists, so a line never voiced is simply silent. The same script makes the two
music tracks (`--music`). The key is `~/.config/wesley/elevenlabs.key` on mac2019, never in
the repo. The first run voiced 114 lines, about 9,600 characters of a 123,000-a-month plan.

## What it costs to run

Nothing, while he plays: no model and no voice service is called by the server or the
client, ever. The same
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
