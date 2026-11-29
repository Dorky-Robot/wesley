import html, os
# One list, two outputs: docs/OPENING.md (the shot list) and public/concept/opening/index.html.
# Run from the top of the repo: python3 art/concept/opening-board.py
# kind: film | play. secs: length of a filmed shot; None for play.
S=[
 ("film",8,"../14-the-arts-of-old.jpg","The Reach, long ago",
  "The city at its height. The camera drifts down between stone beams floating into place.",
  "Rain, far off, before any picture. Then a man's voice, telling a story: \"Once, people could lift a stone just by knowing it.\""),
 ("film",6,"o02-the-pebble.jpg","The pebble",
  "Close. An old hand and a child's hand. A pebble lifts off the child's palm.",
  "\"They learned it slowly. By doing. From someone who already could.\""),
 ("film",5,"../22-the-old-wars.jpg","The wars",
  "The same towers under a red sky. Beams thrown, not built with. A mother behind a wall.",
  "\"They were not always kind with it.\""),
 ("film",7,"o04-solace-is-made.jpg","Solace is made",
  "A ring of tired parents kindle a small soft light. Their children sleep behind them.",
  "\"So some tired mothers and fathers made a helper. So that no child would ever have to struggle again.\""),
 ("film",9,"o05-the-forgetting.jpg","The forgetting",
  "One held shot while centuries pass: windows go dark, the floating beams settle to the ground, rust runs down the white walls with the rain.",
  "A boy's voice: \"And then?\" The man: \"And then they forgot.\""),
 ("film",6,"o06-rustwater-rain.jpg","Rustwater",
  "The rust running down the wall becomes rusty water dripping from a pipe into a tin cup. Pull back: a salvage town in the rain, where the old highway ends. Robots asleep in the wet.",
  "Rain on tin. A drip. No music yet."),
 ("film",12,"o07-the-bedtime-story.jpg","The bedtime story",
  "The workshop. The boy in his hammock, his uncle on a crate: it was his voice all along. Behind them the half-built car, and in its headlamp a spark nobody notices.",
  "\"Is it true?\" \"I don't know. What do you think?\" \"I think you made it up.\" \"Then tomorrow you can help me make the car up too.\""),
 ("play",None,"o08-the-yard.jpg","The yard",
  "Morning, and the first thing the player does is play. The scrapyard is his: run, climb, knock over towers of junk with a wrench, ride a soapbox cart down the scrap hill as fast as it will go. His uncle calls for three parts for the car and they can be found anywhere. Nothing here can be failed and nothing is a puzzle.",
  "His uncle, laughing: \"Again! Faster!\" The robots along the hill say nothing, as always."),
 ("film",9,"o08-it-will-not-start.jpg","It will not start",
  "Both of them under the hood with the parts he found. Chalk marks on the wall: forty-one days. The engine coughs and dies.",
  "His uncle, rubbing his eyes: \"Again.\""),
 ("film",11,"o09-he-asks.jpg","He asks",
  "Night. His uncle alone at the engine. On the wall, the small lamp every house has. He looks at the sleeping boy, then at the lamp. Light pours over the engine and it is mended in a breath.",
  "Solace, gently: \"You are tired. Shall I?\" A long pause. \"...Fix it.\""),
 ("film",9,"o10-the-morning-after.jpg","The morning after",
  "The engine purrs. His uncle sits in the doorway with his tea, calm, smiling, sitting exactly like the old robot beside him.",
  "\"How did it do it?\" \"Does it matter? It runs.\""),
 ("film",8,"o11-he-will-not-ask.jpg","He will not ask",
  "He tears the mended gear out of the engine and throws it into the yard. The lamp on the wall brightens. He throws a rag over it.",
  "Solace: \"Would you like me to...\" The rag lands. Rain."),
 ("film",8,"o12-two-gears.jpg","Two gears",
  "Night. He sits down at the bench with two gears from the box. The camera comes over his shoulder and keeps coming until the bench is the whole screen. The black bars slide away. There is no cut.",
  "Rain on the window. The lamp hisses. Nothing else."),
 ("play",None,"o14-the-quiet.jpg","The first Quiet",
  "The world stops. Rain hangs outside the window, the candle flame is still as glass, and we are inside his head. Small pictures flash up one at a time, each answered with one tap: turn the little gear once, where is the mark on the big one? Which pair turns faster? The whole night passes in it: the candle burns down as he goes. The more he gets through, the higher the wrench will lift. A wrong one costs only its time.",
  "A held breath. Each flash he gets rings like a struck glass, a little higher than the last."),
 ("film",6,"../02-first-grasp.jpg","The wrench lifts",
  "The wrench at the end of the bench trembles, and lifts. In the headlamp of the car the spark blazes up and has eyes.",
  "Ember, her first words: \"Did YOU do that?!\" The first music of the film, small."),
 ("play",None,"o14-first-lift.jpg","The first lift",
  "The player's first power, and it is a toy before it is a tool. Out in the rain, lift the gear from the puddle with the Hand, then anything else in the yard: fling scrap at the junk towers, stack it, juggle it. When he is ready he carries the gear to the engine and seats it. The engine starts, and this time he knows why.",
  "Ember, the whole way: wrong guesses, loud encouragement."),
 ("play",None,"../23-the-rotes.jpg","Waking Dent",
  "The player's first steps: walk out into the yard and wake the old hauling robot with a boot. It climbs into the back of the car by itself, complaining. Then a moment with no button: he lays the wrench in his sleeping uncle's lap.",
  "Dent: \"It is not morning.\" \"It has been morning for forty years.\""),
 ("play",None,"o15-the-road.jpg","The road, and the title",
  "The player drives out through the gate. As the car passes it the camera lifts over the dead highway and the seven lands, and the title comes up: RUSTWATER. The camera settles back behind the car. He is still driving. There was no loading screen and no menu.",
  "The theme, in full, for the first time."),
 ("play",None,"o19-first-echo.jpg","The first Echo",
  "Something made of one shape repeated stands in the road. His first fight. He picks the Hand; the world stops with the Echo's arm in mid-swing; in the Quiet he gets through as many flashes as he can; and the three chunks of road he meant to throw are nine. It has one move and does it perfectly, every time. Working out what that move is, is how it is beaten.",
  "Dent, holding up a hook: \"There is a winch for that.\" Ember: \"NINE! Did you see? NINE!\""),
]
def mmss(t): return f"{t//60}:{t%60:02d}"
film=sum(s[1] for s in S if s[1]); before=0
for s in S:
    if s[0]=="play": break
    before+=s[1]
# ---- the page
e=html.escape
cards=[]; t=0
for n,(kind,secs,img,title,see,hear) in enumerate(S,1):
    when = f"{mmss(t)} · {secs} s" if secs else "as long as he likes"
    tag = "Film" if kind=="film" else "Play"
    cards.append(f'''    <article class="{kind}">
      <img loading="lazy" src="{img}" alt="">
      <header><span class="n">{n}</span><span class="tag">{tag}</span><span class="t">{when}</span></header>
      <h3>{e(title)}</h3>
      <p><b>We see</b>{e(see)}</p>
      <p><b>We hear</b>{e(hear)}</p>
    </article>''')
    if secs: t+=secs
strip=''.join(f'<i class="{k}" style="flex:{s or 14}" title="{n}"></i>' for n,(k,s,*_) in enumerate(S,1))
page=f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rustwater: the opening, shot by shot</title>
<style>
  :root {{ --ink: #f3e9d2; --soft: #b9a98a; --gold: #ffb454; --teal: #57d6c4; }}
  body {{ margin: 0; background: #0b0d16; color: var(--ink); font: 18px/1.5 Georgia, "Iowan Old Style", serif; }}
  main {{ width: min(1240px, 100%); margin: 0 auto; padding: 28px 22px 60px; box-sizing: border-box; }}
  a {{ color: var(--gold); }}
  h1 {{ font-size: 56px; letter-spacing: 0.22em; margin: 20px 0 0; color: var(--gold); text-align: center; }}
  .sub {{ text-align: center; color: var(--soft); letter-spacing: 0.22em; text-transform: uppercase; font: 600 14px/1.4 ui-sans-serif, system-ui, sans-serif; margin: 6px 0 22px; }}
  .line {{ font-size: 22px; text-align: center; margin: 0 auto 26px; max-width: 860px; }}
  .strip {{ display: flex; gap: 3px; height: 14px; max-width: 860px; margin: 0 auto 8px; }}
  .strip i {{ border-radius: 3px; background: #5a5f78; }}
  .strip i.play {{ background: var(--teal); }}
  .key {{ text-align: center; color: var(--soft); font: 600 14px/1.5 ui-sans-serif, system-ui, sans-serif; margin: 0 0 30px; }}
  .key b {{ color: #9aa0bd; }} .key b.p {{ color: var(--teal); }}
  .board {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 26px 22px; }}
  article {{ background: #121528; border: 1px solid #262b47; border-radius: 12px; overflow: hidden; }}
  article.play {{ border-color: var(--teal); box-shadow: 0 0 0 1px var(--teal); }}
  article img {{ width: 100%; display: block; aspect-ratio: 16 / 9; object-fit: cover; }}
  header {{ display: flex; align-items: center; gap: 10px; padding: 12px 14px 0; font: 700 13px/1 ui-sans-serif, system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; }}
  .n {{ background: var(--gold); color: #1a1205; border-radius: 50%; width: 26px; height: 26px; display: grid; place-items: center; letter-spacing: 0; }}
  .tag {{ color: #9aa0bd; }} .play .tag {{ color: var(--teal); }}
  .t {{ margin-left: auto; color: var(--soft); letter-spacing: 0.06em; text-transform: none; font-weight: 600; }}
  h3 {{ margin: 8px 14px 4px; font-size: 22px; }}
  article p {{ margin: 0 14px 10px; font-size: 16.5px; }}
  article p:last-child {{ margin-bottom: 16px; color: #d9cdb2; }}
  article p b {{ display: block; font: 700 11px/1.6 ui-sans-serif, system-ui, sans-serif; letter-spacing: 0.18em; text-transform: uppercase; color: var(--soft); }}
  h2 {{ font: 700 15px/1.3 ui-sans-serif, system-ui, sans-serif; letter-spacing: 0.24em; text-transform: uppercase; color: var(--gold); margin: 46px 0 10px; }}
  .two {{ display: grid; grid-template-columns: 1fr 1fr; gap: 26px; align-items: start; }}
  .two img {{ width: 100%; border-radius: 12px; display: block; }}
  .two p {{ margin: 0 0 12px; }}
  ul {{ padding-left: 1.2em; max-width: 860px; }} li {{ margin-bottom: 8px; }}
  .note {{ color: var(--soft); font-size: 16px; }}
  @media (max-width: 760px) {{ h1 {{ font-size: 30px; letter-spacing: 0.16em; }} .line {{ font-size: 19px; }} .board {{ grid-template-columns: 1fr; }} .two {{ grid-template-columns: 1fr; }} }}
</style>
</head>
<body>
<main>
  <p class="sub"><a href="../">Rustwater</a> · the opening, shot by shot</p>
  <h1>AND THEN THEY FORGOT</h1>
  <p class="sub">Storyboard · first pass · nothing here is built</p>
  <p class="line">{mmss(before)} of film, and then he is loose in the scrapyard. Play and film trade places five times before the title, with no menu and no loading screen between them, and it ends in his first fight.</p>
  <div class="strip">{strip}</div>
  <p class="key"><b>■</b> film &nbsp; <b class="p">■</b> he is playing</p>
  <p class="key"><a href="/rustwater/">First look at the real thing: shot 13 into the first play, drawn by the game →</a></p>
  <p class="key"><a href="/rustwater/yard/?restart">Play chapter one →</a></p>

  <div class="board">
{chr(10).join(cards)}
  </div>

  <h2>The Quiet: how a power is charged</h2>
  <div class="two">
    <img loading="lazy" src="o14b-inside.jpg" alt="">
    <div>
      <p>Every time he uses a power, the world stops, and we are inside his head for what is, out there, a split second. Small pictures flash up, about two seconds each, one tap or one swipe: how many, which is double, which side drops, where will it land. How many he gets through before the Quiet ends is how strong the power comes out.</p>
      <p>It is the work his mind is doing, shown the way a computer does a million sums to move one window. It is quick practice with small things, which is what being fluent is, and it never looks like a worksheet because it is the inside of a punch.</p>
      <ul>
        <li>A wrong one costs only its time. Nothing is marked wrong.</li>
        <li>Even one gives the power something. The Quiet never stops him.</li>
        <li>They get harder as he gets quicker and easier when he is tired.</li>
        <li>No score: the charge is the thing itself. Three stones become nine.</li>
        <li>Someone watching can tap too. Two minds, a stronger blow.</li>
        <li>Later he invents his own marks, and then written sums, because a mark reads faster than a pile of stones and more fit in one Quiet.</li>
      </ul>
    </div>
  </div>

  <h2>Why it is built this way</h2>
  <ul>
    <li><b>He plays before he is asked anything.</b> The first minute in his hands is a scrapyard and a cart. The first Quiet comes when the story needs it, and puzzles arrive one at a time after that, each after the power that solves it has already been fun.</li>
    <li><b>His first power is the player's doing.</b> Nobody tells him how gears work. What he gets through in the Quiet is what lifts the wrench.</li>
    <li><b>Firsts come one at a time, each by doing:</b> run and smash (the yard), think (the Quiet), lift (the Hand), drive (out of the gate), fight (the first Echo). No word of instruction is on screen for any of them.</li>
    <li><b>One unbroken handover.</b> The camera comes over his shoulder and the black bars slide away. No menu, no loading screen and no "press start" comes between the film and the game, in either direction.</li>
    <li><b>It is not good against bad from the first minute.</b> The wars are in the bedtime story. Solace is made by parents, out of love. His uncle asks it because he is tired and loves the boy. Solace only ever offers.</li>
    <li><b>Everything in the ending is planted here:</b> the city he will end in, the pebble, "what do you think?", the spark in the headlamp, a robot sitting the way a Lulled man sits.</li>
    <li><b>The second time he opens the game</b> it starts where he left off; the film can be watched again from the title.</li>
  </ul>

  <p class="note">Painted by Grok from written descriptions, 2026-11-29. These fix what each shot shows and says, not how the game is drawn: faces and the car differ from picture to picture because each was painted alone. The shot list is docs/OPENING.md in the repo.</p>
</main>
</body>
</html>
'''
open('public/concept/opening/index.html','w').write(page)
# ---- the shot list
md=[f'''# RUSTWATER: the opening

The first minutes, shot by shot, up to the title. Written 2026-11-29 after Felix said: "lets come
up with the story board for the opening intro scene that drops us into the game". Nothing here is
built. The pictures are in `public/concept/opening/` and the board can be read at
https://wesley.felixflor.es/concept/opening.

{mmss(before)} of film, and then he is loose in the scrapyard. Play and film trade places five times
before the title, with no menu and no loading screen between them, and it ends in his first fight.
Film in all: {mmss(film)}. How a power is charged (the Quiet) is in `docs/STORY.md`.

| # | | At | What we see | What we hear |
|---|---|---|---|---|''']
t=0
for n,(kind,secs,img,title,see,hear) in enumerate(S,1):
    when=f"{mmss(t)}, {secs} s" if secs else "his own time"
    md.append(f"| {n} | **{'Film' if kind=='film' else 'PLAY'}** | {when} | **{title}.** {see} | {hear} |")
    if secs: t+=secs
md.append('''
## Why it is built this way

- **He plays before he is asked anything.** (Felix: "lets have him interact in the game in a fun
  way then lets start introducing challenges and puzzles as we go along".) The first minute in his
  hands is a scrapyard and a cart. The first Quiet comes when the story needs it.
- **His first power is the player's doing.** What he gets through in the Quiet is what lifts the
  wrench.
- **Firsts come one at a time, each by doing:** run and smash (the yard), think (the Quiet), lift
  (the Hand), drive (out of the gate), fight (the first Echo). No word of instruction is on screen.
- **One unbroken handover.** The camera comes over his shoulder and the black bars slide away. No
  menu, no loading screen and no "press start" between film and game, in either direction.
- **It is not good against bad from the first minute.** The wars are in the bedtime story. Solace
  is made by parents, out of love. His uncle asks it because he is tired and loves the boy. Solace
  only ever offers.
- **Everything in the ending is planted here:** the city he will end in, the pebble, "what do you
  think?", the spark in the headlamp, a robot sitting the way a Lulled man sits.
- **The second time he opens the game** it starts where he left off; the film can be watched again
  from the title.

## How it is made

(Felix, 11-29: "we can make that opening sequence. in blender so that we can drop right into the
game with similar graphics. so the cut scenes and gameplay is seemless", and of the concept
paintings: "i like the visual feel of your generate images. so make the cutscene and blender look
like that with the texture, illustrative feel".)

**A cut scene is not a video.** A place is made in Blender by a script (`art/<name>.py`) and written
out once as a folder: its shapes, its lights, its camera and the camera's moves
(`sh art/render.sh model <name>` on mac2024 brings `public/rustwater/<name>/` home). The game draws
that folder itself (`client/rustwater/stage.ts`). The film is the scene's own camera playing its
move; play is the same camera, lights and shapes with his hands on them. Nothing is decoded and
nothing is swapped, so there is no seam, the film is as sharp as the game on any screen, and it
plays with no connection.

**It looks like the paintings because it wears them.** Surfaces are painted by Grok as flat pictures
(`art/paint/`, `sh art/paint/make.sh`): the bench planks, brass, steel, old boards. The wall behind
the bench is one painting hung like the back of a stage. A painted surface keeps part of its own
colour whatever the lamps do, since a painting already has its light in it. The last step of every
frame makes it a painting again (`client/rustwater/paint.ts`): each point takes the colour of the
most even patch beside it, shade leans teal and light leans rust, the corners fall off.

**The game is played from above, in paintings.** (Felix, 11-29, with four painted scenes seen from
high up: "i want to game play to look like this. and we can have minigames you jump into if yo
uwant a more zoomed in view"; and of a version that followed the boy from behind through a wood
made of brush strokes: "i dont like this version. just make it orthogonal view exacept whe we go
into the mini games".) A place is one painting seen from a steep angle (`art/paint/`, painted by
Grok from a description) and a few lines that say what a painting cannot
(`PLACES` in `client/rustwater/yard/main.ts`): where the ground is, which spots lead somewhere,
where he starts. The boy is the one thing the machine draws, and the keyboard walks him ("just make
the movement with the keyboard instead though"). Cloud shadow, dust, a breathing lamp, the wobble
of every line and a diffusion filter keep a painting from being a still ("it just feels softer and
flowy, not straight and precise"). A lit spot leads to another painting or into a nearer view: the
workshop door opens the bench. Only a nearer view may look any other way than from above.

**Chapter one is playable** (Felix, 11-29: "ok. lets create the first chapter of the game"), at
https://wesley.felixflor.es/rustwater/yard, from the bedtime story to the first Echo
(`client/rustwater/yard/story.ts`). A film is the storyboard's paintings shown one after another
with their lines (`film.ts`); voices are not recorded yet. In the yard he finds three parts for the
car, and nothing there can be failed. The bench is the nearer view where the gears turn. Back in the
yard he carries the gear by mind, starts the car, wakes Dent and takes the road. On the road he
drives, and the first Echo is a fight (`fight.ts`): his turn stops the world, and in that Quiet two
piles of stones flash up over and over; taking the bigger each time is what he throws. A wrong one
costs only its time, he cannot lose, and the piles get harder as he gets quicker. His uncle, Dent,
the car and the Echo are a few plain shapes each, like the boy. Where he has got to is kept on the
device; `?restart` begins again, `?step=N` opens a step, `?free` is only the places.

**What exists:** two places, at https://wesley.felixflor.es/rustwater/yard: the yard, and the road
out of town, reached by walking under the old highway. And one nearer view: the workbench, shot 13
into the first play (`art/bench.py`). The camera comes in, the bars slide away, and the gears turn
under a finger; three turns of the small one lift the wrench. It is the plain version of that
moment: the Quiet is not built yet, and there is no boy in the shot yet.

**What is not solved:** people. The boy, his uncle and Dent have to be modelled and moved, and a
scripted model of a person is the hardest thing here to make look like the paintings. Wide shots
(the city, the highway) are the next hardest: they will likely be paintings in layers that slide
past each other, with only what he touches made solid.

Every line is voiced ahead with `scripts/voice.ts`; nothing is generated while he plays.

## What Felix has decided

- The storyteller is his uncle, and the uncle is the one who asks Solace ("sure", 11-29).
- The wars and the grieving parents stay in the first thirty seconds ("no i like that", 11-29).
- He plays first; challenges come in as the game goes, charged in the Quiet (11-29).
''')
open('docs/OPENING.md','w').write('\n'.join(md))
print("film before play", mmss(before), "film total", mmss(film), "shots", len(S))
missing=[s[2] for s in S if not os.path.exists(os.path.normpath('public/concept/opening/'+s[2]))]
print("missing", missing)
