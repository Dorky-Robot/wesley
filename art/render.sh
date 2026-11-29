#!/bin/sh
# Film a cut scene with Blender on mac2024 (an M4 Max; this box has no Blender) and bring it home.
#
#   sh art/render.sh still opening 120     one frame, into art/out/, to look at
#   sh art/render.sh film opening          every frame, made into public/film/opening.mp4
#   sh art/render.sh model bench           the scene itself, as public/rustwater/bench/, for the game to draw
#
# The scene is art/<name>.py: the whole film is made by that script, so it can be made again.
# Over the tailnet a remote command's exit status always reads 0, so success is told by the file.
set -eu
mode=$1; name=$2; frame=${3:-120}
host=mac2024
there=Projects/dorky_robot/wesley-art
here=$(cd "$(dirname "$0")" && pwd)
rsync -a --delete --exclude out "$here/" "$host:$there/"
mkdir -p "$here/out"
if [ "$mode" = model ]; then
  # a scene is a folder: its shapes, lights and camera in one file, and each painting it wears beside it
  ssh "$host" "cd $there && rm -rf out/$name && mkdir -p out/$name && /opt/homebrew/bin/blender -b -P $name.py -- export out/$name/$name.gltf > out/$name-model.log 2>&1; tail -2 out/$name-model.log; ls -l out/$name"
  rm -rf "$here/../public/rustwater/$name"
  mkdir -p "$here/../public/rustwater"
  rsync -a "$host:$there/out/$name/" "$here/../public/rustwater/$name/"
  [ -s "$here/../public/rustwater/$name/$name.gltf" ] || { echo "no model came back"; exit 1; }
  echo "public/rustwater/$name/"
elif [ "$mode" = still ]; then
  # the last still of that number, whatever scene it was of, is cleared away first: what comes home is this run's or nothing
  ssh "$host" "cd $there && mkdir -p out && rm -f out/still-$(printf %03d "$frame").png && /opt/homebrew/bin/blender -b -P $name.py -- still $frame out > out/$name-still.log 2>&1; tail -2 out/$name-still.log"
  rm -f "$here/out/$name-$(printf %03d "$frame").png"
  rsync -a "$host:$there/out/still-$(printf %03d "$frame").png" "$here/out/$name-$(printf %03d "$frame").png"
  echo "art/out/$name-$(printf %03d "$frame").png"
else
  ssh "$host" "cd $there && rm -rf out/$name out/$name.mp4 && mkdir -p out/$name && /opt/homebrew/bin/blender -b -P $name.py -- anim out/$name > out/$name.log 2>&1; ls out/$name | wc -l; /opt/homebrew/bin/ffmpeg -y -loglevel error -framerate 24 -i out/$name/frame-%04d.png -c:v libx264 -pix_fmt yuv420p -crf 23 -preset slow -movflags +faststart -an out/$name.mp4; ls -l out/$name.mp4"
  mkdir -p "$here/../public/film"
  # the last film made is cleared away there before this one is rendered, so what comes home is this run's or nothing
  rsync -a "$host:$there/out/$name.mp4" "$here/../public/film/$name.mp4"
  [ -s "$here/../public/film/$name.mp4" ] || { echo "no film came back"; exit 1; }
  echo "public/film/$name.mp4"
fi
