# Reel kit

Cut a hype reel from models running in a browser. Headless Chrome steps the page frame by frame on a virtual clock, a canvas page adds grades, slam text and hits from an edit you write as data, and ffmpeg encodes the result. Every pixel comes from the real page. No AI image or video generation is involved, and there are no npm or Python packages.

It's the toolchain behind the *Mutiny Moves* teaser, packaged as a standalone preview. Tested on macOS; Linux and Windows support is not yet verified.

**You need:** Chrome, Chromium, Edge or Brave · Node 22 or newer · Python 3 · ffmpeg (with libx264 and AAC).

## Quick start: make a reel without a model or song

From the extracted kit folder, run:

```bash
sh examples/quick-start.sh
```

This uses the bundled three-clock canvas, a generated beat, and the same capture and render pipeline as the template. It writes `work/clock-reel.mp4`. To try your own model, replace the source in step 2 below. Use only model pages and capture specs you trust; the kit opens Chrome and can run the JavaScript in a spec.

## Song plus page to MP4 in five commands

```bash
python3 tools/beats.py song.mp3 work/song.json
```
```bash
node tools/capture.mjs examples/capture.json work/clips --page path/to/model.html
```
```bash
python3 edl.py work/clips work/edl.json work/song.json
```
```bash
node tools/render.mjs work/edl.json work/frames
```
```bash
ffmpeg -framerate 30 -i work/frames/%05d.jpg -i song.mp3 -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 256k -shortest -movflags +faststart reel.mp4
```

1. **Map the song.** Prints loudness per second and writes the tempo, the first beat, every beat and the strong drum hits to `song.json`.
2. **Capture.** Opens the page, drags across its canvas for 150 frames (5 s of page time) and saves JPEGs to `work/clips/hero/`. Every frame advances the page exactly 1/30 s, however slow the machine is.
3. **Write the edit.** `edl.py` is the template: a 5-second cut of the `hero` clip on the song's beats, with slam text, a typed line, a caption, flashes and an end card. Copy it and change the shots and words.
4. **Composite.** Draws each output frame from the edit in headless Chrome.
5. **Encode** with the song. The edit's times count from the start of the audio file, so to cut to a section, trim it first (`ffmpeg -ss 30 -t 20 -i song.mp3 cut.wav`) and use `cut.wav` in steps 1 and 5.

No song yet? Make a 120 BPM test beat (this is how the test reel was made):

```bash
ffmpeg -f lavfi -i "aevalsrc='0.9*sin(2*PI*(45+140*exp(-mod(t,0.5)*28))*mod(t,0.5))*exp(-mod(t,0.5)*9)+0.25*(random(0)*2-1)*exp(-mod(t+0.25,0.5)*70)':s=44100:d=6" beat.wav
```

**Review without watching:** tile every sixth frame into one image.

```bash
ffmpeg -framerate 30 -i work/frames/%05d.jpg -vf "select=not(mod(n\,6)),scale=320:-1,tile=6x6" -frames:v 1 sheet.jpg
```

Changing the cut means editing a line in `edl.py` and re-running steps 3 to 5. Nothing upstream is captured again.

## Look at a page first

```bash
node tools/look.mjs path/to/page.html look.jpg
```

Lists the page's buttons, inputs (with slider ranges) and canvases, and saves a screenshot, so you know what to click, set or select in the capture spec.

## Capture spec

A JSON file with `clips`, each one a folder of frames. `page` is a path (relative to the spec), an absolute path or an `http(s)` URL; `--page` on the command line overrides it for every clip.

| Field | Default | What it does |
|---|---|---|
| `id` | | Folder name, and the name the edit uses |
| `page` | | The page to open |
| `sel` | `canvas` | CSS selector of the element to frame. Or `clip: [x, y, w, h]` in CSS pixels |
| `w`, `h`, `dsf` | 1920, 1080, 2 | Browser window size and device pixel ratio. 2 gives sharp frames to zoom into |
| `loadWait` | 2500 | Real milliseconds to wait after load (for fetches, WebAssembly, WebGL) |
| `warm` | 30 | Virtual 33 ms steps before setup |
| `setup` | | Steps run before frame 0: `{click: "Button label"}`, `{set: ["#slider", 40]}`, `{js: "code"}`, `{key: "ArrowRight"}`, `{wait: ms}` (virtual), `{real: ms}` |
| `frames` | 90 | Frames to capture |
| `dt`, `speed` | 33.3, 1 | Virtual ms per frame. `speed: 3` gives 3x page time per frame |
| `sub` | 2 | Sub-steps per frame (each runs the page's animation callbacks) |
| `at` | | Actions at a frame: `{f: 40, click: "Output"}` (also `set`, `js`, `key`) |
| `ramp` | | Move a slider across frames: `{sel, from, to, f0, f1, ease}` |
| `orbit` | | Mouse drag from `(x, y)` (0..1 of the clip) by `dx, dy` pixels over frames `f0..f1` |
| `wheel` | | Scroll: `{f0, f1, dy}` per frame (negative `dy` zooms in on most 3D views) |
| `timers` | false | Also put `setTimeout`/`setInterval` on the virtual clock (or pass `--timers`) |
| `hide` | true | Hide everything but canvases while capturing. `false` keeps the page's own UI |
| `quality` | 88 | JPEG quality |

After each clip it prints `distinct N/M` (how many frames differ) and how many animation callbacks and timers the virtual clock ran. `distinct 1/150` means nothing moved.

**The virtual clock.** Before any page script runs, `performance.now`, `Date.now`, `new Date()` and `requestAnimationFrame` are replaced, and time moves only when the capture steps it. With `timers` on, `setTimeout` and `setInterval` fire in time order inside each step too. Use it when a page paces itself with timers. Results repeat exactly: two captures of the same spec give identical frames.

## The edit

`edl.py` explains each option where it's used. The shot options it doesn't show:

| Option | What it does |
|---|---|
| `stutter: 12` | Step the clip at 12 frames per second, for a choppy look |
| `hold: 0.3` | Freeze on the frame reached 0.3 s into the shot |
| `loop`, `reverse` | Loop the clip, or play it backwards |
| `ease` | Zoom/pan easing: `lin` (default), `in`, `out`, `inout` |
| `rgb: 8`, `glitch: .5`, `grain: .3` | Steady RGB split, glitch slices and film grain for the shot |
| `punch`, `rgbHit`, `shakeHit` | Override the automatic hit on the cut |
| `chip: "TEXT"`, `chipColor` | A boxed word above the caption. Only put a result here if a check actually ran |

Output size and frame rate are `W, H, FPS` at the top of `edl.py`. For a phone reel use `1080, 1920` and halve the text sizes. Text is drawn by the browser, so any font works and ffmpeg doesn't need `drawtext`.

## Fonts

The text stacks try, in order: font files in `fonts/` (or `--fonts dir` on `render.mjs`), the macOS faces the original reel used (Avenir Next Condensed, DIN Condensed, Menlo), open faces if installed (Oswald, Bebas Neue, Anton, JetBrains Mono, IBM Plex Mono, DejaVu Sans Mono), and finally Impact or Courier New. `render.mjs` prints the face each role ended up with. To see what Linux and Windows users will get, set `FONTS = 'open'` in `edl.py`: that skips the macOS faces. See `fonts/README.md`.

## Chrome

`tools/cdp.mjs` uses `CHROME` if it's set (`CHROME=/path/to/chrome`). Otherwise it looks in the usual places for Chrome, Chromium, Edge and Brave on macOS, Windows and Linux, then on `PATH`. Each run uses a throwaway profile and a free debugging port. Extra flags go in `CHROME_FLAGS`, for example `--no-sandbox` in a container. On Linux without a GPU, WebGL may also need `--enable-unsafe-swiftshader`. Neither flag has been tried with this kit.

Run one capture or render at a time on a laptop: each one is a full Chrome rendering at 2x.

## Pages that work

The capture works on any page that draws to a `<canvas>` and animates with `requestAnimationFrame`, or with timers if `--timers` is on. Tested on 16 Dec 2026, macOS, Chrome headless, Node 22.23:

| Page | Served as | Result |
|---|---|---|
| Tideglass chapter, *One Point West* (three.js) | `file://` | **Ran.** The example spec's drag cranks the wheel; after a full turn the page swings to its compass view by itself. 150 frames, 115 distinct. One rAF callback per step. `--timers` changes nothing (frames byte-identical), since its motion is all rAF. |
| import mutiny demo, *Silt Workshop* (`workshop.html?clip`, three.js and the Mutiny kernel) | `http://` from esbuild | **Ran.** Its tweens follow the virtual clock, but its pauses are `setTimeout`. With `--timers` the whole 30-second story fits in 300 frames at `speed: 3`. Without it, the same frames cover only about half the story and the first transition skips |
| MutinyBIM editor, 3D view, showcase model (`npm run demo`) | `http://` from the dev server | **Ran.** The virtual clock drives it (four rAF callbacks per step). Real and `--timers` captures are byte-identical. Left-drag orbits, the wheel zooms (`dy: -6` per frame is plenty; `-40` dives into the ground). Spec: `examples/mutiny-editor.json` (run on port 3096) |
| `examples/clock-check.html` | `file://` | **Ran.** Hands on rAF, `setInterval` and `Date.now`. With `--timers` two captures are byte-identical and all three hands agree; with real timers 24 of 60 frames differ between runs |

Also checked: font fallback (macOS faces; no files → Impact and Courier New; a Bebas Neue file in `--fonts` → Bebas Neue), portrait output (1080x1920), the audio scripts on the test beat (120.02 BPM, first beat 0.000 s, a hit on every kick), and `CHROME` pointing at a missing file (clear error).

**Not tested:** Linux and Windows (the Chrome search and the open-font path were written for them but have only run on macOS); an Oswald file; a MutinyBIM `/embed` route as such (none was served in the checkouts tried; the import mutiny demo is the closest thing tested); a real song through `beats.py` (only the synthetic beat).

**Known limits:**
- CSS animations, transitions and the Web Animations API don't follow the virtual clock. The capture hides non-canvas UI and turns transitions off, so this rarely shows.
- Web Workers and `OffscreenCanvas` in a worker run in real time.
- Timings a page shows ("proved in 12 ms") read the virtual clock and come out near zero. Only canvases are captured by default, so they usually aren't in the shot.
- With `--timers`, a page that waits on a timer while loading doesn't move until the warm-up steps start.
- A `file://` page that `fetch`es its own files needs serving instead: `python3 -m http.server` in its folder.

Speed on a fanless M-series MacBook Air: capture about 10 frames a second at 2x (2380x2160), composite about 17 frames a second at 1080p.

## Files

| File | What |
|---|---|
| `tools/cdp.mjs` | Finds and drives headless Chrome over the DevTools Protocol, using Node's built-in WebSocket |
| `tools/capture.mjs` | Virtual clock, scripted input, frame capture |
| `tools/look.mjs` | Lists a page's controls and takes a screenshot |
| `tools/render.mjs`, `tools/compositor.html` | The compositor: grades, RGB split, whips, glitch, grain, vignette, text, HUD |
| `tools/beats.py`, `tools/hits.py`, `tools/grid.py` | Song map; hit list to paste or tune (`--thr`, `--gap`); beat-grid drift and repeat finder for splices (`--repeat A B`) |
| `edl.py` | The edit template |
| `examples/` | One-clip capture spec, the editor spec, the clock check page |
| `fonts/` | Drop open font files here |

License: MIT for the kit source. Model pages, recordings, music and fonts you supply are not relicensed by the kit.
