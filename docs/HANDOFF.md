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
      world.ts        generateWorld(seed, depth): one level of the Deep, rooms and corridors
      curriculum.ts   skills, mastery, and the math question makers
      content.ts      what a content pack is, and validatePack, its gate
      challenges.ts   the mechanisms that lock doors, as plain data and pure functions
      story.ts        the storyline's shape, and which lines are spoken by whom
      room.ts         one level with people in it: monsters, locks, the Warden, experience
      hub.ts          one room per level in use; moves a player down the stairs
      protocol.ts     the messages, a player's profile, what a level is worth
    server/     http (static files, /join, /api), the socket, files on disk
    client/     three.js: engine/ draws, game/ plays, ui/ is the HUD, rtc/ is calls
    content/    packs (orders, Echoes, a Warden's questions) and story.json
    scripts/    build, proof, ship, write-quests, voice
    tests/      vitest: the rules, and every mechanism played through a room

**A level is one road.** After the second release Felix said (2026-11-28): "i dont like how
i have to go a stage to solve things. its should feel more like diablo, where im killing a
bunch of monster and stuff, but along the way i have to answer or solve actual things that
creatively work in physics, science, math, calculus, history, philosophy." So the islands
with places to visit are gone. `generateWorld` cuts a level out of the dark: a camp with a
fire, five rooms in a row whose far doors are held shut by the mechanism standing in them, a
Warden's hall with the stairs down, and three more rooms off to the side. Every room and
corridor past the camp holds a pack: motes (one blow, in swarms), Murks, now and then a
brute. Killing earns experience; levels bring hearts, a harder blow, three arrows at once
(`levelOf`, `maxHpAt`, `blowAt`, `volleyAt`). A mechanism sleeps while anything in its room
is alive, so a fight never breaks a stone under him. Fainting wakes him at the nearest room
he has already put right.

**Ideas made physical, then named.** "you can solve angles of reflection stuff to unlock a
level … or calculus problems without using equtions but actual stuff that make the concepts
come alive. and when he gets through it we can show he formal equations and concepts." The
mirrors turn in 15-degree steps and the beam is traced with real geometry, showing "40° in ·
40° out" at every bounce (a test measures the law of reflection from the beam itself). The
rolling bridge is the integral: he sets a cart's speed for each second, the speeds stack up
as a graph, and when he steps on the ROLL stone the cart reaches the far ledge only if they
add up. That sum is the whole rule: a second rule he could not see (speed changing by at most
one a second) left a plan that plainly added up shut, and was taken out. When a lock opens, its page carries `formal`: "angle in =
angle out (θᵢ = θᵣ)", "d = ∫ v dt". Nothing is named before he has done it.

**One concept carries every lesson: a Challenge.** A site is a round stone floor with a spec
(what was generated) and a state (how far the players have got). After the first release
Felix said (2026-11-28, with a screenshot of an Echo's multiple-choice question): "its too
boring. i want it to feel like a fun game. with a really cool story line, but going through
the story line requires actual problem solving and reasoning that a 3rd grader should have."
So no challenge offers a menu of answers. Each is worked out, then done:

| kind | where | what he does | what it asks of him |
|---|---|---|---|
| stones | in the room | finds a way across a 5 by 5 number maze | which stones fit a rule (multiples of 6; "makes 24": 3×8, 30−6…), and a path |
| mirrors | in the room | turns mirrors (a blow is 15 degrees) until the beam reaches a crystal | that light leaves at the angle it arrived, shown live at each bounce |
| flow | in the room | sets a cart's speed for each second so it rolls exactly the gap | that distance is speed added up over time: the area under the graph |
| targets | in the room | shoots four totems in order | a life cycle, a food chain, a timeline, a value scale |
| race | a game he steps into | races a mine cart against a Murk, steering through gates | arithmetic at speed: the right gate is a burst of speed, a wrong one a stall and the reason |
| mixing | a game he steps into | tips paints into a bowl, sees what they make, brushes it on a statue | primary colors, tints, complements, found by trying |
| echo | a game he steps into | swaps four cards until an Echo's memories read first to last | what has to happen before what (making papyrus, an aqueduct, a fossil) |

**No two alike.** The second and third releases stood every lock on the same round floor with
a ring and eight pillars, and words floating over it. Felix: "thi sis realluy confusing. all
the puzzle shouldn't be the same 'stage area' style. you can even make mini games that you
go into and play interactively. he also likes racing cars". The stage is gone; a lock is only
itself (a cart at a starting arch, a statue and a paint bench, an Echo by a table of cards).
Three locks are games of their own in `client/mini/`, drawn on their own canvas by
`MiniHost`: he walks up, presses the button, plays, and the result goes to the room as a
`mini` message, which `Room.mini` checks against the lock's spec before any door opens. A
hit from a monster throws him back out of a game, sword in hand. The sum stones were retired.

A wrong step is cheap and always explains itself: a wrong stone breaks and says what it
really makes; an Echo hints in their own voice; fainting only sends him back to the last room
he restored. Nothing comes into the camp.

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
any order; the story only counts pages. The plot is Spinoza's question of what makes a thing
good or bad (Felix: "the whole plot could be the philosophical exploration of spinoza points
of view of right or wrong and how it depends"). The keeper of the fire is Bento, a lens
grinder, which was Spinoza's name and trade, and what he says is the philosopher's, in words
a nine-year-old can hold: music is good for the sad, bad for one who needs quiet, nothing to
one who cannot hear; everything strives to keep being what it is; do not laugh at a thing or
hate it, understand it; a fear you understand grows smaller; joy is what growing feels like.
The last Mapkeeper, Wren, is hiding in the Hush because she came to believe being wrong was
bad in itself. Her voice (the Gray Keeper) taunts him at each Warden; Ember, the spark in his
lantern, tells every beat. After each Warden, Bento asks a question with no wrong answer
(`warden.ponder`): was Tally bad? was being wrong bad? is Wren bad? Each answer gets a reply
that takes it seriously and turns it over.

Every spoken line (the story, and each Echo's lines) is voiced ahead of time with ElevenLabs
by `scripts/voice.ts`, filed in `public/voice/` under a hash of its words; `client/voice.json`
lists what exists, so a line never voiced is simply silent. The same script makes the two
music tracks (`--music`). The key is `~/.config/wesley/elevenlabs.key` on mac2019, never in
the repo. The first run voiced 114 lines (9,628 characters); the Spinoza rewrite voiced 61 more (7,261) and dropped 37, of a 123,000-a-month plan.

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

- **A proof must walk like a person.** The room refuses a leap over 12, so a helper that
  jumps him to a circle's edge is sent straight back, forever; a pillar may stand exactly
  where he was told to go; and a straight line across a mechanism steps on it. The proof
  walks out of a room, around mechanisms, and gives up on a spot it cannot reach.
- **"Near the mechanism" is the room's walls, never a circle.** A 20-step circle reached into
  the corridor and unseen stragglers kept a lock asleep (`inLockRoom` in `shared/room.ts`).
  And anything that stops him acting must be said where he is looking.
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
