#!/bin/sh
# Builds the Gamblium demo film, 16:9. FORMS=v builds the vertical, a film of its own: silent, with its clicks and effects as separate tracks (its music is not in the repository, see score-v.py).   LIB=<lemo-opuscar library> [WORKERS=4] sh marketing/demo-film/build.sh
# Heavy: run it on GitHub Actions (.github/workflows/demo-film.yml), not on a laptop. The pictures in shots/ come from
# capture.mjs, which needs an installed Gamblium and is run by hand.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
: "${LIB:?set LIB to the Lemo-Opuscar library folder}"; export LIB
PY="$LIB/.venv/bin/python"; [ -x "$PY" ] || PY="$LIB/.venv/Scripts/python.exe"
mkdir -p "$HERE/out"; cd "$LIB"
for f in ${FORMS:-h}; do                                     # two edits: each its own length, score and subtitles
  if [ "$f" = v ]; then q="fmt=v"; size=1080x1920; name=gamblium-demo-vertical; at=11.9; else q="fmt=h"; size=1920x1080; name=gamblium-demo; at=9; fi
  node core/render/events.mjs "$HERE" --q "$q" --size $size --out "$HERE/out/events-$f.json"
  if [ "$f" = v ]; then
    "$PY" "$HERE/score-v.py"
    [ -n "$SOUND_ONLY" ] || node core/render/video.mjs "$HERE" --fps 30 --workers "${WORKERS:-4}" --q "$q" --size $size --out "$HERE/out/$name-silent.mp4"
    continue
  fi
  "$PY" "$HERE/score.py" $f
  "$PY" core/render/srt.py "$HERE/out/cues-$f.json" "$HERE/out/$name.srt"
  [ -n "$SOUND_ONLY" ] && continue
  node core/render/video.mjs "$HERE" --fps 30 --workers "${WORKERS:-4}" --q "$q" --size $size --out "$HERE/out/video-$f.mp4"
  LEMO_COLOR=bt709 sh core/render/mux.sh "$HERE/out/video-$f.mp4" "$HERE/out/mix-$f.wav" "$HERE/out/$name.mp4" 30 0
  ffmpeg -y -loglevel error -ss $at -i "$HERE/out/$name.mp4" -frames:v 1 -q:v 2 "$HERE/out/$name-poster.jpg"
done
