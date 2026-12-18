"""Map a song: loudness, tempo, beat grid and strong hits, written to one JSON file.

  python3 tools/beats.py song.mp3 song.json [--bpm N] [--thr 8]

ffmpeg decodes the track to 4 kHz mono. Every 10 ms we take RMS energy of the full mix, a low band (kick)
and a high band (snare, hats). Rises in those bands are onsets. Autocorrelating the onsets gives the tempo
(pass --bpm if you know it better), a grid search gives the first beat, and peak picking gives the hits.
Output keys: duration, bpm, period, first_beat, beats, hits, plus the envelopes the other scripts read.
Needs ffmpeg on PATH (or FFMPEG=/path/to/ffmpeg). Python 3 standard library only.
"""
import json, math, os, shutil, struct, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hits import find_hits          # noqa: E402
from grid import beat_phase, onset  # noqa: E402

SR, HOP = 4000, 40  # 10 ms frames
FF = os.environ.get('FFMPEG') or shutil.which('ffmpeg') or sys.exit('ffmpeg not found: install it or set FFMPEG=/path/to/ffmpeg')


def env(path, filt=None):
    a = [FF, '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR)] + (['-af', filt] if filt else []) + ['-f', 's16le', '-']
    raw = subprocess.run(a, capture_output=True, check=True).stdout
    n = len(raw) // 2; x = struct.unpack(f'<{n}h', raw[:n * 2])
    return [math.sqrt(sum(v * v for v in x[i:i + HOP]) / HOP) for i in range(0, n - HOP + 1, HOP)]


def flux(e):
    return [0] + [max(0, e[i] - e[i - 1]) for i in range(1, len(e))]


def tempo(o, lo=60, hi=200):
    """Beat period in seconds from the onset autocorrelation, with a parabolic peak fit."""
    m = sum(o) / len(o); s = [v - m for v in o]
    def ac(L): return sum(s[i] * s[i + L] for i in range(0, len(s) - L))
    best = max(range(int(6000 / hi), int(6000 / lo) + 1), key=ac)
    c0, c1, c2 = ac(best - 1), ac(best), ac(best + 1); den = c0 - 2 * c1 + c2
    d = 0.5 * (c0 - c2) / den if den else 0
    return (best + d) / 100


def main(argv):
    def opt(name):
        if name in argv:
            i = argv.index(name); v = argv[i + 1]; del argv[i:i + 2]; return float(v)
        return None
    bpm, thr = opt('--bpm'), opt('--thr') or 8.0
    if len(argv) < 3:
        sys.exit(__doc__)
    src, out = argv[1], argv[2]
    full = env(src); kick = env(src, 'lowpass=f=120'); hi = env(src, 'bandpass=f=2500:width_type=h:w=2000')
    n = min(len(full), len(kick), len(hi)); full, kick, hi = full[:n], kick[:n], hi[:n]
    J = dict(source=os.path.basename(src), rate=100, duration=round(n / 100, 2),
             kickFlux=[round(v, 1) for v in flux(kick)], hiFlux=[round(v, 1) for v in flux(hi)], full=[round(v, 1) for v in full])
    o = onset(J)
    win = o[:min(len(o), 120 * 100)]                    # tempo from the first two minutes keeps it quick
    period = 60 / bpm if bpm else tempo(win)
    first = beat_phase(o, 0, min(J['duration'], 30), period)
    J.update(bpm=round(60 / period, 2), period=round(period, 5), first_beat=first,
             beats=[round(first + k * period, 3) for k in range(int((J['duration'] - first) / period) + 1)],
             hits=find_hits(J, thr=thr, gap=min(0.2, period * 0.45)))
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    json.dump(J, open(out, 'w'))
    db = lambda r: 20 * math.log10(max(r, 1e-3) / 32768)
    print('second  dB(full)  dB(kick)  dB(high)')
    for s in range(0, n // 100):
        r = lambda q: math.sqrt(sum(v * v for v in q[s * 100:(s + 1) * 100]) / 100)
        print(f'{s:5d}  {db(r(full)):8.1f}  {db(r(kick)):8.1f}  {db(r(hi)):8.1f}')
    print(f'duration {J["duration"]} s, tempo {J["bpm"]} BPM (or {J["bpm"] * 2:.1f} / {J["bpm"] / 2:.1f} if it sounds off), '
          f'first beat {first} s, {len(J["beats"])} beats, {len(J["hits"])} hits -> {out}')


if __name__ == '__main__':
    main(sys.argv[:])
