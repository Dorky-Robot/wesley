# RUSTWATER: the opening

The first minutes, shot by shot, up to the title. Written 2026-11-29 after Felix said: "lets come
up with the story board for the opening intro scene that drops us into the game". Nothing here is
built. The pictures are in `public/concept/opening/` and the board can be read at
https://wesley.felixflor.es/concept/opening.

1:38 of film, and then the gears are in his hands. From there he is never taken out of the
game again: he turns, lifts, walks and drives his way to the title. Film in all: 1:44.

| # | | At | What we see | What we hear |
|---|---|---|---|---|
| 1 | **Film** | 0:00, 8 s | **The Reach, long ago.** The city at its height. The camera drifts down between stone beams floating into place. | Rain, far off, before any picture. Then a man's voice, telling a story: "Once, people could lift a stone just by knowing it." |
| 2 | **Film** | 0:08, 6 s | **The pebble.** Close. An old hand and a child's hand. A pebble lifts off the child's palm. | "They learned it slowly. By doing. From someone who already could." |
| 3 | **Film** | 0:14, 5 s | **The wars.** The same towers under a red sky. Beams thrown, not built with. A mother behind a wall. | "They were not always kind with it." |
| 4 | **Film** | 0:19, 7 s | **Solace is made.** A ring of tired parents kindle a small soft light. Their children sleep behind them. | "So some tired mothers and fathers made a helper. So that no child would ever have to struggle again." |
| 5 | **Film** | 0:26, 9 s | **The forgetting.** One held shot while centuries pass: windows go dark, the floating beams settle to the ground, rust runs down the white walls with the rain. | A boy's voice: "And then?" The man: "And then they forgot." |
| 6 | **Film** | 0:35, 6 s | **Rustwater.** The rust running down the wall becomes rusty water dripping from a pipe into a tin cup. Pull back: a salvage town in the rain, where the old highway ends. Robots asleep in the wet. | Rain on tin. A drip. No music yet. |
| 7 | **Film** | 0:41, 12 s | **The bedtime story.** The workshop. The boy in his hammock, his uncle on a crate: it was his voice all along. Behind them the half-built car, and in its headlamp a spark nobody notices. | "Is it true?" "I don't know. What do you think?" "I think you made it up." "Then tomorrow you can help me make the car up too." |
| 8 | **Film** | 0:53, 9 s | **It will not start.** Morning. Both of them under the hood. Chalk marks on the wall: forty-one days. The engine coughs and dies. | His uncle, rubbing his eyes: "Again." |
| 9 | **Film** | 1:02, 11 s | **He asks.** Night. His uncle alone at the engine. On the wall, the small lamp every house has. He looks at the sleeping boy, then at the lamp. Light pours over the engine and it is mended in a breath. | Solace, gently: "You are tired. Shall I?" A long pause. "...Fix it." |
| 10 | **Film** | 1:13, 9 s | **The morning after.** The engine purrs. His uncle sits in the doorway with his tea, calm, smiling, sitting exactly like the old robot beside him. | "How did it do it?" "Does it matter? It runs." |
| 11 | **Film** | 1:22, 8 s | **He will not ask.** He tears the mended gear out of the engine and throws it into the yard. The lamp on the wall brightens. He throws a rag over it. | Solace: "Would you like me to..." The rag lands. Rain. |
| 12 | **Film** | 1:30, 8 s | **Two gears.** Night. He sits down at the bench with two gears from the box. The camera comes over his shoulder and keeps coming until the bench is the whole screen. The black bars slide away. There is no cut. | Rain on the window. The lamp hisses. Nothing else. |
| 13 | **PLAY** | his own time | **The gears are in your hands.** The first thing the player does. Turn the small gear and the big one creeps. Each has one chalk mark. No numbers and no words: the marks meet again when the small one has gone round three times. A second pair from the box behaves differently. On the third pair he chalks where he thinks the big one will stop before he turns it. When he is right, he has understood it. | The gears ticking. Nobody tells him anything. |
| 14 | **Film** | 1:38, 6 s | **The wrench lifts.** The wrench at the end of the bench trembles, and lifts. In the headlamp of the car the spark blazes up and has eyes. | Ember, her first words: "Did YOU do that?!" The first music of the film, small. |
| 15 | **PLAY** | his own time | **The first lift.** The player's first power. Out in the rain, lift the gear from the puddle with the Hand: hold it steady or it drops. Carry it to the engine and seat it on the right shaft, so the wheels turn the way he now knows they must. The engine starts, and this time he knows why. | Ember, the whole way: wrong guesses, loud encouragement. |
| 16 | **PLAY** | his own time | **Waking Dent.** The player's first steps: walk out into the yard and wake the old hauling robot with a boot. It climbs into the back of the car by itself, complaining. Then a moment with no button: he lays the wrench in his sleeping uncle's lap. | Dent: "It is not morning." "It has been morning for forty years." |
| 17 | **PLAY** | his own time | **The road, and the title.** The player drives out through the gate. As the car passes it the camera lifts over the dead highway and the seven lands, and the title comes up: RUSTWATER. The camera settles back behind the car. He is still driving. There was no loading screen and no menu, and the first Echo is on the road ahead. | The theme, in full, for the first time. |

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
