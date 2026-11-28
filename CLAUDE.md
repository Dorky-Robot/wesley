# The Lost Atlas (wesley)

Read `docs/HANDOFF.md` before changing anything. The rules that are easy to break:

- **The player is a child in grades 3 to 4.** Every word on screen is for him: short, plain,
  kind. A mistake costs a walk, never progress, and always comes with the reason.
- **Touch first.** He plays on a tablet. Nothing may need a keyboard or a mouse; every action
  has a button a thumb can hit (44 px or more). Keys and a gamepad are extras.
- **One concept: a Challenge, and none of them is a quiz.** A new lesson is a new generator
  or new content for one of the ways of asking in `shared/challenges.ts` (a number maze, sum
  stones, totems shot in order, mirrors, an Echo's memories walked into order, paint). Never
  a menu of answers in a dialog: Felix called that boring, and he was right. A new way of
  asking must be something he reasons out and then does with his body in the world.
- **It has to look and feel like a game.** The look is decided in `client/engine/gfx.ts`
  (isometric, pixel-art resolution, night, his lantern, the Hush mist). Words he must read
  go on the sharp label layer (`gfx.label`), never into the low-resolution scene.
- **Nothing is made up live in front of him.** Content comes from packs in `content/`, written
  ahead by `scripts/write-quests.ts` and let in only through `validatePack`, a second
  fact-checking pass, and a person reading the file. Never call a model from the server or
  the client.
- **The story is decided ahead.** `content/story.json` is the plot; it advances by pages
  found, not by which place he visits, and the fifth page wakes the island's Warden. New
  story is new lines in that file, never text generated while he plays. Every spoken line
  is voiced ahead of time by `scripts/voice.ts` (ElevenLabs); after changing a line, run it
  and commit the new files. Playing must cost nothing.
- **Only invited people.** There are no public rooms and no way in without a link made with
  `wesley-admin invite`. Camera and microphone start off. Do not add anything that lets a
  stranger reach him.
- **The rules live once, in `shared/`.** The server and an offline browser run the same room.
  Anything both must agree on (the world, a challenge, damage) goes there, with a test in
  `tests/` that plays it through a room.
- **Every script opens its browser through `scripts/browser.mjs`**, which mutes it. A test
  fails otherwise.
- **Ship with `sh ship.sh` from main.** It proves the build, backs up the data and rolls back
  by itself. Production is mac2019; run it there.

Commit in micro-commits: one idea each, and the message says why.
