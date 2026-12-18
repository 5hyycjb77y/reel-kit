#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p work
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "aevalsrc='0.85*sin(2*PI*55*t)*exp(-mod(t,0.5)*16)':s=44100:d=6" work/beat.wav
node tools/capture.mjs examples/clock-capture.json work/clock-clips
python3 edl.py work/clock-clips work/clock-edl.json
python3 - work/clock-edl.json <<'PY_EDIT'
import json, sys
from pathlib import Path
p = Path(sys.argv[1])
edit = json.loads(p.read_text())
labels = {"> import mutiny": "> capture clock demo", "REAL MODEL.": "REAL PAGE.", "MUTINY": "REEL", "REEL": "KIT", "YOUR MODEL  //  YOUR TRACK  //  ONE BROWSER": "YOUR PAGE  //  YOUR TRACK  //  ONE BROWSER"}
for cue in edit["texts"]:
    cue["text"] = labels.get(cue["text"], cue["text"])
edit["hud"]["left"] = "REEL KIT // CLOCK DEMO"
edit["fx"] = [effect for effect in edit["fx"] if effect["kind"] != "flash"]
p.write_text(json.dumps(edit))
PY_EDIT
node tools/render.mjs work/clock-edl.json work/clock-frames
ffmpeg -hide_banner -loglevel error -y -framerate 30 -i work/clock-frames/%05d.jpg -i work/beat.wav -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -movflags +faststart work/clock-reel.mp4
printf '\nCreated work/clock-reel.mp4\n'
