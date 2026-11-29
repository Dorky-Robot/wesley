#!/bin/sh
# Concept art, painted by Grok on a box whose SuperGrok sign-in is live (xgrok check says "up").
# One picture for each line of prompts.tsv (name, tab, what is in it); the look is the same for all.
#   sh make.sh            every picture not made yet
#   sh make.sh 03-lulled  that one again
# No names and nothing about real people go in a prompt: the boy is "a nine-year-old boy".
set -eu
cd "$(dirname "$0")"
PATH="$HOME/.local/bin:$PATH"
LOOK="Cinematic concept art for an animated feature film, soft hand-painted look, rich light, warm rust-orange and teal palette, wide shot, far-future world gently overgrown with nature. No text, no lettering, no logos, no watermark."
mkdir -p out
while IFS="$(printf '\t')" read -r name what; do
  [ -n "$name" ] || continue
  if [ $# -gt 0 ] && [ "$1" != "$name" ]; then continue; fi
  if [ $# -eq 0 ] && [ -s "out/$name.jpg" ]; then continue; fi
  echo "== $name"
  xgrok image --aspect 16:9 -o "out/$name.jpg" "$LOOK $what" 2>&1 | tail -2
done < prompts.tsv
ls -l out
