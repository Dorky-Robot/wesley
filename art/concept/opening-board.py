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
 ("film",9,"o08-it-will-not-start.jpg","It will not start",
  "Morning. Both of them under the hood. Chalk marks on the wall: forty-one days. The engine coughs and dies.",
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
 ("play",None,"o13-the-bench.jpg","The gears are in your hands",
  "The first thing the player does. Turn the small gear and the big one creeps. Each has one chalk mark. No numbers and no words: the marks meet again when the small one has gone round three times. A second pair from the box behaves differently. On the third pair he chalks where he thinks the big one will stop before he turns it. When he is right, he has understood it.",
  "The gears ticking. Nobody tells him anything."),
 ("film",6,"../02-first-grasp.jpg","The wrench lifts",
  "The wrench at the end of the bench trembles, and lifts. In the headlamp of the car the spark blazes up and has eyes.",
  "Ember, her first words: \"Did YOU do that?!\" The first music of the film, small."),
 ("play",None,"o14-first-lift.jpg","The first lift",
  "The player's first power. Out in the rain, lift the gear from the puddle with the Hand: hold it steady or it drops. Carry it to the engine and seat it on the right shaft, so the wheels turn the way he now knows they must. The engine starts, and this time he knows why.",
  "Ember, the whole way: wrong guesses, loud encouragement."),
 ("play",None,"../23-the-rotes.jpg","Waking Dent",
  "The player's first steps: walk out into the yard and wake the old hauling robot with a boot. It climbs into the back of the car by itself, complaining. Then a moment with no button: he lays the wrench in his sleeping uncle's lap.",
  "Dent: \"It is not morning.\" \"It has been morning for forty years.\""),
 ("play",None,"o15-the-road.jpg","The road, and the title",
  "The player drives out through the gate. As the car passes it the camera lifts over the dead highway and the seven lands, and the title comes up: RUSTWATER. The camera settles back behind the car. He is still driving. There was no loading screen and no menu, and the first Echo is on the road ahead.",
  "The theme, in full, for the first time."),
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
  ul {{ padding-left: 1.2em; max-width: 860px; }} li {{ margin-bottom: 8px; }}
  .note {{ color: var(--soft); font-size: 16px; }}
  @media (max-width: 760px) {{ h1 {{ font-size: 30px; letter-spacing: 0.16em; }} .line {{ font-size: 19px; }} .board {{ grid-template-columns: 1fr; }} }}
</style>
</head>
<body>
<main>
  <p class="sub"><a href="../">Rustwater</a> · the opening, shot by shot</p>
  <h1>AND THEN THEY FORGOT</h1>
  <p class="sub">Storyboard · first pass · nothing here is built</p>
  <p class="line">{mmss(before)} of film, and then the gears are in his hands. From there he is never taken out of the game again: he turns, lifts, walks and drives his way to the title.</p>
  <div class="strip">{strip}</div>
  <p class="key"><b>■</b> film &nbsp; <b class="p">■</b> he is playing</p>

  <div class="board">
{chr(10).join(cards)}
  </div>

  <h2>Why it is built this way</h2>
  <ul>
    <li><b>The first thing he does is the thing the story is about.</b> Nobody tells him how gears work. He turns them until he sees it, and the film answers by lifting the wrench. His first power is something the player earned, not something the story handed over.</li>
    <li><b>Four firsts, one at a time, each by doing:</b> turn (the gears), lift (the Hand), walk (to Dent), drive (out of the gate). No word of instruction is on screen for any of them.</li>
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

{mmss(before)} of film, and then the gears are in his hands. From there he is never taken out of the
game again: he turns, lifts, walks and drives his way to the title. Film in all: {mmss(film)}.

| # | | At | What we see | What we hear |
|---|---|---|---|---|''']
t=0
for n,(kind,secs,img,title,see,hear) in enumerate(S,1):
    when=f"{mmss(t)}, {secs} s" if secs else "his own time"
    md.append(f"| {n} | **{'Film' if kind=='film' else 'PLAY'}** | {when} | **{title}.** {see} | {hear} |")
    if secs: t+=secs
md.append('''
## Why it is built this way

- **The first thing he does is the thing the story is about.** Nobody tells him how gears work. He
  turns them until he sees it, and the film answers by lifting the wrench. His first power is
  something the player earned.
- **Four firsts, one at a time, each by doing:** turn (the gears), lift (the Hand), walk (to Dent),
  drive (out of the gate). No word of instruction is on screen for any of them.
- **One unbroken handover.** The camera comes over his shoulder and the black bars slide away. No
  menu, no loading screen and no "press start" between film and game, in either direction.
- **It is not good against bad from the first minute.** The wars are in the bedtime story. Solace
  is made by parents, out of love. His uncle asks it because he is tired and loves the boy. Solace
  only ever offers.
- **Everything in the ending is planted here:** the city he will end in, the pebble, "what do you
  think?", the spark in the headlamp, a robot sitting the way a Lulled man sits.
- **The second time he opens the game** it starts where he left off; the film can be watched again
  from the title.

## How it would be made

The filmed shots are Blender on mac2024 by script (`art/<name>.py`, `sh art/render.sh film <name>`),
as the opening film of the game that exists now is. Every line is voiced ahead with
`scripts/voice.ts`; nothing is generated while he plays. The handover in shot 12 needs the game's
own camera to start exactly where the film's ends, so that shot is rendered by the game, not by
Blender. A film needs a connection and a decoder; without either the game opens on shot 12.

## What is Felix's to decide

1. The storyteller is his uncle, and the uncle is the one who asks Solace. That is you. Say if you
   would rather it were someone else.
2. Is the gear puzzle the right first thing to put in his hands, or should the first minute of play
   be a fight?
3. The wars and the parents who have buried children are in the first thirty seconds, said in one
   line each and shown from far off. Too much for the opening, or right?
''')
open('docs/OPENING.md','w').write('\n'.join(md))
print("film before play", mmss(before), "film total", mmss(film), "shots", len(S))
missing=[s[2] for s in S if not os.path.exists(os.path.normpath('public/concept/opening/'+s[2]))]
print("missing", missing)
