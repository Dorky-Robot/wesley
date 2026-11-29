# The Lost Atlas (wesley)

Read `docs/HANDOFF.md` before changing anything. The rules that are easy to break:

- **The player is a child in grades 3 to 4.** Every word on screen is for him: short, plain,
  kind. A mistake costs a walk, never progress, and always comes with the reason.
- **Touch first.** He plays on a tablet. Nothing may need a keyboard or a mouse; every action
  has a button a thumb can hit (44 px or more). Keys and a gamepad are extras.
- **An iPhone is not a small Android.** Safari keeps a touch for itself (scroll, swipe back,
  zoom, select) unless the page claims it touch by touch: `touch-action` in the styles is not
  enough, so `client/game/input.ts` claims the touches of anything held or dragged, and the
  proof plays a few steps in Safari's engine at a phone's size. A new control that is held or
  dragged is added to that list; one that is tapped once keeps its `click`.
- **It is a dungeon crawl, and the fighting is the game.** A level is one road of rooms full
  of monsters (`shared/world.ts`). Felix: "its should feel more like diablo, where im killing
  a bunch of monster and stuff, but along the way i have to answer or solve actual things".
  Never send him off to a separate place to be taught: what he has to work out is the lock on
  the door he already needs to get through.
- **The learning is invisible, or it is homework.** Felix: "the challenges are too obviously
  homework problem. I want it to be invisible ... first principles and just be fun
  interactively, and through mastering the game you master these very useful things ... You
  gains master through trials and iterations, not memorizing equations". A lock shows no sum,
  no "= ?", no subject name: the idea is in how the thing behaves, he finds it by trying, a
  wrong try costs nothing and says what happened (never what to do), and the equation is kept
  in the Atlas for whoever goes looking. The ratchet door is the model (`RatchetSpec`): a
  bolt, stones that each throw it a fixed length, a lock to land in. The Lantern Run is the
  other: gaps, ramps of three lengths, a gear stick, and a ghost of the jump he would make
  (`RaceJump`). Still to be remade this way: the Warden's answer orbs, the totems, the
  bridge's sum.
  Wren's pages are offered on the card, never played at him.
- **Films are made in Blender on mac2024, by script.** `art/<name>.py` builds and films a
  scene with no hand-made files; `sh art/render.sh film <name>` renders it there and brings
  `public/film/<name>.mp4` home. A chapter names its film in `content/story.json`. A film
  needs a connection and a decoder; without either the story goes on without it.
- **One concept: a Challenge, and none of them is a quiz.** A lock is a mechanism from
  `shared/challenges.ts`. Never a menu of answers in a dialog. A new one must make an idea
  physical: he works it out first, with no symbols, and only when it opens does the page show
  how it is written (`formal` in `pageFor`). A lock sleeps while anything in its room is alive.
- **No two locks may look or play alike.** Felix: "thi sis realluy confusing. all the puzzle
  shouldn't be the same 'stage area' style. you can even make mini games that you go into and
  play interactively." There is no shared stage: a lock is only itself, standing in its room.
  Some are worked in the room (the maze, the mirrors, the bridge, the totems). Others are
  games he steps into, each with its own screen and its own way of playing (`client/mini/`:
  the Lantern Run cart race, the paint bench, an Echo's film strip). The browser plays a
  game; the room checks the result (`Room.mini`). Wesley likes racing cars: more of that.
- **It is Wesley's game, made from what he asked for.** Felix: "its still feed generic, make it
  custom to wesley". In the game before this one he typed his wishes, and they are the spec:
  a Cybertruck, a red Tesla, a blue minivan, "I want to drive", "everything to be one coin",
  "six coins", "one thousand coins". So the garage by the camp fire sells those cars at those
  prices (`shared/cars.ts`) and he drives them through the Deep; a battery that fills while
  he fights on foot keeps the sword the game, and a car waits outside a lock that is awake.
  The people it knows by name are in `content/story.json` (`names`): a line may say `{name}`
  and is voiced once for each of them; the others are the crew he races. Who they are to
  him is not written down anywhere, so give them no role that guesses it.
- **He sorts pictures, not only words.** Felix: "the games still feel lame. like the fixing the
  order. maybe instead of words they are interactive sorting games or mini video lessons".
  Every step of every order in a pack carries a picture (`icons`: an emoji, a color, a short
  number), the gate refuses a set where two steps share one, and an Echo's memory is a strip
  of film he puts back together and runs. A new set of steps comes with its pictures.
- **It is one adventure, shared.** Felix: "When we're playing multiplayer we should be sharing
  the same adventure. So when Wesley is doing a activity there should be a way for us to all
  see the same activity so we could help". Whoever comes in joins the level the others are on
  and may follow them on the stairs, even to a level he has not opened (`shared/hub.ts`). A
  lock opened or a Warden beaten counts for everyone on the level. Whatever game or lesson is
  on one screen is sent to the others as a small picture a few times a second
  (`client/game/share.ts`), so every activity, and every one to come, can be watched with no
  code of its own. A watcher's tap on the picture is shown to the one playing, under the
  watcher's name, and counts in his game as his own would (Felix: "I cant tap to help him");
  only Next and Done stay his. Pictures are heavy and a phone's connection is thin: the full
  stream goes only to whoever has the activity open large, the server drops a picture before
  it lets one delay a game message, and someone whose connection drops comes back where he
  stood. A fault in a browser is reported home as one line in the server's log (`/api/oops`).
- **Two trees, and what feeds each is the point** (`shared/skills.ts`). Skills (sword, bow,
  heart) are bought with levels, so with fighting. Tech (lantern, car) is bought with pages,
  so with what he works out at a lock. Nothing is handed to him by a level except a heart
  every second one; he chooses the rest. The room decides what he may learn.
- **Every lock he opens gets its cut scene, and the story moves on in it.** Felix: "epic cut
  scene with each mission to push the story line and explain the concepts in more general
  ways that fits the theme and story line". Two black bars close in, the game's own camera
  rises over the room, rings of its color roll out as the Hush lets go, and Ember tells the
  next beat (`startCine` in `client/game/game.ts`). Then, the first time for that kind of
  lock, the page of the Atlas it was hiding: a lesson is a page Wren wrote, it says the idea
  in general (what else in the world works this way) and why the Hush hid it. A new lesson
  is written that way, not as a bare fact.
- **The first time a kind of lock opens, Bento teaches what was behind it** (`client/lesson/`,
  the words in `content/story.json` under `lessons`). Felix: "a mini lecture, but deguised as
  a video game skills he needs to master to keep moving forward". Each line has a picture
  that moves under it and Bento's voice, made ahead; it ends with a turn that is the child's
  own, and he goes on by doing it. It is drawn, not filmed, so it stays sharp, small and
  free to play. Once for each kind of lock: a lecture heard twice is a chore.
- **Bento speaks for Spinoza, accurately.** Nothing is good or bad in itself, only for
  someone; everything strives to keep being what it is; understand a thing rather than hate
  it. His question after each Warden has no wrong answer, and every reply takes the answer
  seriously. Do not turn those into right-and-wrong.
- **It has to look and feel like a game, and look sharp.** The look is decided in
  `client/engine/gfx.ts`: isometric, night, his lantern, the Hush mist, drawn at the screen's
  own resolution with smooth edges, soft shadows, relief on stone and brick, and reflections
  from a blurred made-up room. (It began as pixel art drawn small; Felix: "still blocky and
  low resolution ... Just make the graphics look very nice".) Nothing is ray traced: a phone
  browser cannot afford it. How sharp it is drawn is lowered by itself, within a second, on
  a device that cannot keep 45 frames a second, and raised again when it can (`pace`); a
  device with no graphics chip starts plain. New geometry is round and smooth-shaded, new
  surfaces get a relief map (`reliefTexture`). Words he must read go on the label layer
  (`gfx.label`).
- **Nothing is made up live in front of him.** Content comes from packs in `content/`, written
  ahead by `scripts/write-quests.ts` and let in only through `validatePack`, a second
  fact-checking pass, and a person reading the file. Never call a model from the server or
  the client.
- **The story is decided ahead.** `content/story.json` is the plot; it advances by pages
  found, not by which room he opens, and the fifth page wakes the level's Warden. New
  story is new lines in that file, never text generated while he plays. Every spoken line
  is voiced ahead of time by `scripts/voice.ts` (ElevenLabs); after changing a line, run it
  and commit the new files. Playing must cost nothing.
- **Only invited people.** There are no public rooms and no way in without a link. A link is
  made on the box with `wesley-admin invite`, or inside the game by someone whose own link
  was marked `wesley-admin admin "<name>"`: a gold button in their tool row lists who can play
  and shows any link as a QR code to scan; there they also rename people and turn a link off
  or back on (off keeps the progress; nobody can turn off their own), and delete for good one
  that is already off (that erases the player's progress; it takes those two steps on purpose). Anyone changes their own
  name at the top of the Atlas. That mark lives on the link on the box, never in the profile, which
  comes back from the browser. Camera and microphone start off. Do not add anything that
  lets a stranger reach him, and do not give a child admin rights.
- **The rules live once, in `shared/`.** The server and an offline browser run the same room.
  Anything both must agree on (the world, a challenge, damage) goes there, with a test in
  `tests/` that plays it through a room.
- **Every script opens its browser through `scripts/browser.mjs`**, which mutes it. A test
  fails otherwise.
- **Ship with `sh ship.sh` from main.** It proves the build, backs up the data and rolls back
  by itself. Production is mac2019; run it there.

- **How the Deep is drawn is something he earns** (`client/engine/drawn.ts`). Felix, 2026-11-29:
  "port the style of [/rustwater/drawn] to the existing game dungeoun structure ... we can give
  people poweru ups that 'redraws' the scene ... as you master more and more it becomes more
  powerful". The world begins as a pencil sketch on paper; each level wins a redraw (Ink, Paint,
  Leaves, Glow) and the new look sweeps out from where he stands as a ring. It is one last pass over
  every frame plus brush-stroke leaves on the floor, so it costs the rooms nothing. A new redraw is a
  new row in `REDRAWS` and `LOOKS`. `?redraw=N` fixes one, and `node scripts/redraw-look.mjs <folder>`
  pictures all of them. He has also said the story may go ("we can drop the story line and just make
  it be a game where you get more and more cool powerups"): that is not done yet.

## Rustwater, being built beside it

Felix called for a clean slate on 2026-11-28: a story first, then a game worked back from it. The
story is `docs/STORY.md`, its opening shot by shot is `docs/OPENING.md`, and both are shown at
`/concept`. What is built of it lives at `/rustwater` (`client/rustwater/`), a second page of the
same site; the rules above describe the game that is live, and stay in force for it.

- **A cut scene is not a video.** A place is made in Blender by a script (`art/<name>.py`) and written
  out as a folder (`sh art/render.sh model <name>`, into `public/rustwater/<name>/`); the game draws
  it (`client/rustwater/stage.ts`). The film is that scene's own camera playing its move, and play
  is the same camera with his hands on things. Felix: "so the cut scenes and gameplay is seemless".
- **It looks like its concept paintings.** Felix: "make the cutscene and blender look like that with
  the texture, illustrative feel". Surfaces wear flat paintings from `art/paint/` (Grok, on a box
  whose `xgrok check` says "up"; no names or real people in a prompt), a wall may be one painting
  hung as a backdrop, and every frame ends in the painter's pass (`client/rustwater/paint.ts`). A new
  surface is painted, never a plain colour.
- **It is played from above, in paintings; a nearer view is a mini-game you step into.** Felix: "i
  want to game play to look like this. and we can have minigames you jump into if yo uwant a more
  zoomed in view", and of a version that followed the boy from behind: "i dont like this version.
  just make it orthogonal view exacept whe we go into the mini games". So every place he walks in is
  seen from high above, and only a mini-game may look any other way. A place is one painting
  (`art/paint/`, 16:9, seen from a steep angle, no people in it) and its entry in `PLACES` in
  `client/rustwater/yard/main.ts`: where the ground is, which spots lead to another place or into a
  nearer view, where he starts. Read the ground off the painting and check it with `?mask`, which
  draws its edge. `node scripts/yard-look.mjs <server> <folder>` saves pictures.
- **Chapter one is a list of steps** (`client/rustwater/yard/story.ts`): a film, a thing to do in a
  place, or a nearer view he steps into. A film is paintings with their lines (`film.ts`). The fight
  and the Quiet are `fight.ts`: his turn stops the world, flashes come, and how many he gets is how
  strong the power is; a wrong one costs only its time and he cannot lose. Every line is written in
  the file ahead of time and nothing is made up while he plays. `?restart`, `?step=N` and `?free`
  are for whoever is working on it; `node scripts/chapter-look.mjs <server> <folder>` opens every
  step and saves a picture.
- **A big place can be built in Blender from numbers** (`art/reach.py`: the Reach at its height, made
  when Felix said of its painting "lets try to construct this place as a 3d model ... lets see if we
  can pull it off with blender"). A few kinds of building are made once and stood hundreds of times;
  rock, walkways and floating beams are made from a plan of where the plateaus stand.
  `sh art/render.sh still reach <1|2|3>` renders a view on mac2024 with the path tracer (about a
  minute and a half), `sh art/render.sh model reach` writes the model to `public/rustwater/reach/`,
  with `plan.json` beside it: where each plateau's top ends, where the walkways run, how much ground
  each building takes. `/rustwater/reach` (`client/rustwater/reach/main.ts`) stands the boy in it,
  seen from above like every place he walks; holding Space draws the eye back so the spires stand
  over him; `?turn` is the model alone. Each kind of building is one shape drawn many times, which
  is what keeps 4,600 pieces at 60 frames a second. Weathering made inside Blender's renderer does
  not come across to the browser: there every surface is its plain colour.
  The walked city is drawn as an illustration (`client/rustwater/ink.ts`): a line of ink wherever
  the distance to the eye breaks or bends, then the painter's pass; `?plain` shows the bare model.
  Blender can ink its own pictures too: views 11, 12 and 13 are views 1, 2 and 3 with Freestyle
  lines (about five minutes each). `node scripts/reach-look.mjs <server> <folder>` saves pictures.
- **The vibe Felix is after is the game Sumiro** (xikhar.github.io/sumiro; 2026-11-29: "this is the
  vibe of game im looking for"): third-person, fully 3D, drawn as an ink painting on warm paper, with
  painted mountains in mist. Its maker's method: one generated reference video for the look, assets
  rebuilt from screenshots of it in Blender, the character made by an image-to-3D service (Tripo),
  concept art for each level, all placed in three.js by agents. `client/rustwater/sumi.ts` is our
  first test of the look (`/rustwater/reach/?sumi`): pen lines where facing or distance breaks,
  three ink washes, mist, bare paper for sky. We have no image-to-3D tool; that is the gap.
- **A place may also be drawn by the page, with no painting** (`client/rustwater/drawn/main.ts`,
  made when Felix asked "is there any way to not use generated images but render this
  programatically?"). Foliage is brush strokes, the light is painted once from above into one
  picture that everything asks, the road is slabs worked out from numbers. It gives what a painting
  cannot (he walks behind a tree, leaves move, a place has no edge) and is plainer than a painting,
  most of all for particular made things. Which way the game goes is his to say; until he does, both
  are kept and proved.
- **The keyboard walks him.** Felix: "just make the movement with the keyboard instead though".
  Arrow keys or W A S D; a tap does not move him. A screen with no keyboard gets a thumb stick (hold
  and drag), which is the same push in a direction.
- **It is soft and flowing, never straight and precise.** Felix: "it just feels softer and flowy, not
  straight and precise. we can you diffusion filters on the camera". The last pass over every frame
  (`client/rustwater/paint.ts`) bends every line a little (`wobble`) and can lay a diffusion filter
  over the picture (`soft`, with a glow pass before it); cloud shadow, dust and a breathing lamp keep
  a painting from being a still.
- **A scene's paintings are files beside it, not packed inside it.** The page may fetch only from its
  own address, and a packed picture reaches the browser as a blob, which that rule refuses.
- **He plays before he is asked anything, and a power is charged in the Quiet** (`docs/STORY.md`).
- **The tile world is floating islands explored one at a time** (`client/rustwater/tiles/`; Felix,
  2026-11-29: "really like this 3d modelling. what if we want it so that we procedurally generate the
  tiles and you expand your world by solving one tile at a time. we store the procedurally generated
  blocks of the map so they become fully explorable"). Each tile is a seeded slab of rock with turf
  and whatever grows and stands on it (cabins, lamps, palms, ferns, ruins, yards), made from the
  world seed mixed with the tile's (i, j) coordinates, so a tile made again from the same numbers is
  the same tile leaf for leaf. Only "this square has been won" needs storing (localStorage now, server
  later). Night scene, isometric orthographic camera, arrow keys / WASD, lights follow him. Walking
  to the edge of a solved tile triggers a challenge (the Quiet's bigger-pile flashes); on success the
  tile rises into place and its neighbours appear as dark ghosts. Everything solid on a tile is one
  merged mesh coloured point by point, keeping the draw count low. `tile.ts` builds a tile, `main.ts`
  runs the world. `node scripts/tiles-look.mjs <server> <folder>` saves pictures.

Commit in micro-commits: one idea each, and the message says why.
