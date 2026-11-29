#!/bin/sh
# The painted surfaces and backdrops of Rustwater, painted by Grok on a box whose SuperGrok sign-in
# is live (xgrok check says "up"). One picture for each line of prompts.tsv: name, shape, what it is.
# They are what gives the game the look of its concept art (Felix, 2026-11-29: "i like the visual
# feel of your generate images. so make the cutscene and blender look like that with the texture,
# illustrative feel"): a model made by art/<name>.py wears these, it is not coloured by number.
#   sh make.sh            every picture not made yet
#   sh make.sh planks     that one again
# No names and nothing about real people go in a prompt.
set -eu
cd "$(dirname "$0")"
PATH="$HOME/.local/bin:$PATH"
LOOK="Hand-painted in the style of the background art of a rich illustrated animated feature film: visible soft brush strokes, painterly, warm rust-orange and teal palette, lovingly detailed. No text, no lettering, no logos, no watermark, no border."
while IFS="$(printf '\t')" read -r name shape what; do
  [ -n "$name" ] || continue
  if [ $# -gt 0 ] && [ "$1" != "$name" ]; then continue; fi
  if [ $# -eq 0 ] && [ -s "$name.jpg" ]; then continue; fi
  echo "== $name"
  xgrok image --aspect "$shape" -o "$name.jpg" "$LOOK $what" 2>&1 | tail -2
done < prompts.tsv
ls -l *.jpg
