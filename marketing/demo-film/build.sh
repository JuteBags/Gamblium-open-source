#!/bin/sh
# Builds the Gamblium demo film, 16:9 and 9:16.   LIB=<lemo-opuscar library> [WORKERS=4] sh marketing/demo-film/build.sh
# Heavy: run it on GitHub Actions (.github/workflows/demo-film.yml), not on a laptop. The pictures in shots/ come from
# capture.mjs, which needs an installed Gamblium and is run by hand.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
: "${LIB:?set LIB to the Lemo-Opuscar library folder}"; export LIB
PY="$LIB/.venv/bin/python"; [ -x "$PY" ] || PY="$LIB/.venv/Scripts/python.exe"
mkdir -p "$HERE/out"; cd "$LIB"
node core/render/events.mjs "$HERE" --out "$HERE/out/events.json"
"$PY" "$HERE/score.py"
"$PY" core/render/srt.py "$HERE/cues.json" "$HERE/out/gamblium-demo.srt"
for f in h v; do
  if [ "$f" = v ]; then q="fmt=v"; size=1080x1920; name=gamblium-demo-vertical; else q="fmt=h"; size=1920x1080; name=gamblium-demo; fi
  node core/render/video.mjs "$HERE" --fps 30 --workers "${WORKERS:-4}" --q "$q" --size $size --out "$HERE/out/video-$f.mp4"
  LEMO_COLOR=bt709 sh core/render/mux.sh "$HERE/out/video-$f.mp4" "$HERE/out/mix.wav" "$HERE/out/$name.mp4" 30 0
  ffmpeg -y -loglevel error -ss 18 -i "$HERE/out/$name.mp4" -frames:v 1 -q:v 2 "$HERE/out/$name-poster.jpg"
done
