"""The edit, written as data. Copy this file, change the shots and words, run it, render.

  python3 edl.py framesDir edl.json [song.json]

framesDir is what capture.mjs wrote (one folder of JPEGs per clip). song.json is from tools/beats.py: with it,
cuts land on the song's beats and strong hits that aren't cuts get a small pulse. Without it the grid is 120 BPM.
This example is 5 seconds cut from one clip called "hero". Times are seconds from the start of the audio.
Python 3 standard library only.
"""
import json, os, sys

if len(sys.argv) < 3:
    sys.exit(__doc__)
FRAMES, OUT = sys.argv[1], sys.argv[2]
SONG = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else None

# ---- output and look
W, H, FPS = 1920, 1080, 30   # 1080, 1920 for a phone (portrait) reel; text sizes are pixels, so scale them too
FONTS = 'auto'               # 'auto': fonts/ files, then macOS faces, then open faces. 'open': skip the macOS faces
HUD = 'MUTINY // REEL'       # top-left corner text; None for no corner text or timecode
RED, ICE = '#ff3a22', '#dff6ff'

# ---- the beat grid
BPM = SONG['bpm'] if SONG else 120
FIRST = SONG['first_beat'] if SONG else 0.0
def beat(n):                 # time of beat n (beat 0 is the first beat of the audio you edit to)
    return round(FIRST + n * 60 / BPM, 3)
END = beat(10)               # the reel runs 10 beats (5 s at 120 BPM); the file ends at END

# ---- shots: sh(start, clip, options). Each shot runs until the next one starts.
#  in_      first frame of the clip to use          speed   clip frames per output frame (2 = double speed)
#  grade    raw steel hot mono white neg negHot      z0, z1  zoom at the start and end of the shot (1 = fill)
#  cx0,cy0  centre of the frame in the clip, 0..1    cx1,cy1 where it drifts to by the end
#  label    lower-left caption, typed on              big     a harder punch, shake and RGB hit on the cut
#  dim      darken under text (0..1)                 nocut   no automatic hit on this cut
#  rgb, glitch, grain, stutter, hold, loop, reverse, ease: see the README
S = []
def sh(t0, clip=None, **o): S.append(dict(t0=t0, clip=clip, **o))

sh(0.0, None, nocut=True)                                              # black: typed line
sh(beat(1), 'hero', grade='white', in_=0, speed=.6, z0=1.5, z1=1.7, nocut=True)
sh(beat(2), 'hero', grade='raw', in_=30, z0=1.15, z1=1.3, label='ONE PAGE // ONE CLIP')
sh(beat(3), 'hero', grade='steel', in_=60, speed=1.5, z0=1.8, cx0=.45, cy0=.5, whip=1)
sh(beat(4), 'hero', grade='hot', in_=90, z0=1.3, big=True, dim=.25)    # REAL MODEL.
sh(beat(5), 'hero', grade='neg', in_=20, speed=2, z0=1.4, whip=-1)
sh(beat(6), 'hero', grade='raw', in_=100, z0=1.2, z1=1.35, big=True, dim=.25)  # REAL MOTION.
sh(beat(7), 'hero', grade='steel', in_=40, speed=.8, z0=1.1, z1=1.25, dim=.6, big=True)  # end card

# ---- words on screen: tx(start, end, text, options)
#  style  slam (big condensed, pops in) | din (spaced caps) | type (terminal, typed on) | logo
#  size   pixels   x, y  centre, 0..1   color / colors (one per line)   pop  how hard it lands
#  ls     letter spacing   ca  RGB split on the text   overBlack  also draw during blackouts
T = []
def tx(t0, t1, text, **o): T.append(dict(t0=t0, t1=t1, text=text, **o))
tx(0.04, beat(1), '> import mutiny', style='type', x=.36, y=.5, size=54, cps=48, overBlack=True)
tx(beat(4), beat(5), 'REAL MODEL.', size=260)
tx(beat(6), beat(7), 'REAL MOTION.', size=260, color=RED)
tx(beat(7), END, 'MUTINY', size=100, y=.32, ls=44, pop=.35, color=ICE)
tx(beat(7) + .15, END, 'REEL', size=380, y=.54, pop=.7, jitterHold=1.5)
tx(beat(8), END, 'YOUR MODEL  //  YOUR TRACK  //  ONE BROWSER', style='din', size=44, y=.77, pop=.08, ls=6, color='#e8eef0')

# ---- effects: flash (color), shake, rgb, punch (zoom kick). amt, decay (higher = shorter), dur
FX = []
def fx(t, kind, **o): FX.append(dict(t=t, kind=kind, **o))
fx(beat(1), 'flash', amt=1, decay=5, dur=.8)
fx(beat(4), 'flash', amt=.7, decay=9); fx(beat(4), 'shake', amt=35, decay=6, dur=.5)
fx(beat(6), 'flash', amt=.7, color='#ff2414', decay=9)
fx(beat(7), 'flash', amt=1, decay=6, dur=.8); fx(beat(7) + .15, 'shake', amt=45, decay=5, dur=.7)

BLACKOUTS = [[0.0, beat(1)]]           # [start, end]: plain black (texts with overBlack still show)
CHROME = [[beat(2), beat(7)]]           # when the HUD corner text shows
SUSTAIN = []                            # [dict(t0=, t1=, shake=3, rgb=3)]: steady grit for a stretch

# ---- below here: housekeeping, no need to edit
for i, x in enumerate(S):               # slow drift on shots with a fixed pan, so no frame sits dead still
    if x.get('clip') and 'cx1' not in x:
        x['cx1'] = x.get('cx0', .5) + (.035 if i % 2 else -.035)
shots = []
for i, s in enumerate(S):
    s = dict(s); s['t1'] = S[i + 1]['t0'] if i + 1 < len(S) else END
    if 'in_' in s:
        s['in'] = s.pop('in_')
    shots.append(s)
cuts = [x['t0'] for x in shots]
hits = [h['t'] for h in SONG.get('hits', [])] if SONG else []
pulses = [h for h in hits if h < END and min(abs(h - c) for c in cuts) > .08 and not any(a <= h < b for a, b in BLACKOUTS)]

# warn about clips that are missing or too short for the shot
for s in shots:
    if not s.get('clip'):
        continue
    d = os.path.join(FRAMES, s['clip'])
    if not os.path.isdir(d):
        print(f"warning: no clip folder {d}")
        continue
    n = len([f for f in os.listdir(d) if f.endswith('.jpg')])
    last = s.get('in', 0) + (s['t1'] - s['t0']) * FPS * s.get('speed', 1)
    if last > n and not s.get('loop'):
        print(f"note: shot at {s['t0']:.2f} s wants clip frame {last:.0f} of {s['clip']} ({n} frames); it will hold the last frame")

json.dump(dict(frames=os.path.abspath(FRAMES), w=W, h=H, fps=FPS, fonts=FONTS, hud=dict(left=HUD) if HUD else False,
               duration=END, shots=shots, texts=T, fx=FX, pulses=pulses, sustain=SUSTAIN, blackouts=BLACKOUTS, chrome=CHROME),
          open(OUT, 'w'), indent=1)
print(f'{len(shots)} shots, {len(T)} texts, {len(FX)} fx, {len(pulses)} pulses, {END:.2f} s at {BPM:.1f} BPM -> {OUT}')
