"""Beat grid checks and repeat finding on a song map (made by beats.py).

  python3 tools/grid.py song.json [--bpm N] [--window 6]     where the beat falls, window by window
  python3 tools/grid.py song.json --repeat A B                where the bars from A to B seconds come back

The first form prints the first beat in each window, so you can see if the grid drifts, and scores a few
tempos around the estimate. The second cross-correlates the onset envelope to find a splice point:
if the chorus at A..B returns D seconds later, cutting from A to A+D lands on the same beat.
Python 3 standard library only.
"""
import json, sys

RATE = 100  # envelope frames per second (10 ms)


def onset(J):
    return [k + h * 0.5 for k, h in zip(J['kickFlux'], J['hiFlux'])]


def beat_phase(o, a, b, period):
    """Time of the first beat at or after a that best lines up a grid of the given period with the onsets."""
    best = None
    for p10 in range(0, int(period * 1000)):
        p = p10 / 1000; s = 0; k = 0
        while True:
            t = a + p + k * period
            if t >= b:
                break
            i = int(round(t * RATE)); s += max(o[max(0, i - 1):i + 2] or [0]); k += 1
        if best is None or s > best[0]:
            best = (s, p)
    return round(a + best[1], 3)


def grid_score(o, a, b, period):
    p = beat_phase(o, a, b, period); s = 0; k = 0
    while p + k * period < b:
        i = int(round((p + k * period) * RATE)); s += max(o[max(0, i - 1):i + 2] or [0]); k += 1
    return p, s / max(1, k)


def find_repeat(o, a, b, top=6):
    """Lags (s) at which the onset pattern from a..b repeats later in the song, best first."""
    A = o[int(a * RATE):int(b * RATE)]; n = len(A)
    na = sum(x * x for x in A) ** .5 or 1
    out = []
    for L in range(n, len(o) - int(a * RATE) - n):
        B = o[int(a * RATE) + L:int(a * RATE) + L + n]
        nb = sum(x * x for x in B) ** .5 or 1
        out.append((sum(x * y for x, y in zip(A, B)) / (na * nb), L))
    out.sort(reverse=True)
    picked = []
    for c, L in out:                     # skip near-duplicates of a lag already picked
        if all(abs(L - q) > RATE // 4 for _, q in picked):
            picked.append((c, L))
        if len(picked) == top:
            break
    return [(round(L / RATE, 2), round(c, 3)) for c, L in picked]


def main(argv):
    def opt(name, n=1):
        if name in argv:
            i = argv.index(name); v = argv[i + 1:i + 1 + n]; del argv[i:i + 1 + n]; return [float(x) for x in v]
        return None
    bpm, win, rep = opt('--bpm'), opt('--window'), opt('--repeat', 2)
    if len(argv) < 2:
        sys.exit(__doc__)
    J = json.load(open(argv[1])); o = onset(J); dur = len(o) / RATE
    if rep:
        a, b = rep
        print(f'pattern {a:.2f}-{b:.2f} s comes back after (delta s, match 0..1):', find_repeat(o, a, b))
        print('splice: cut from a beat T in the pattern to T + delta; the beat lines up.')
        return
    period = 60 / bpm[0] if bpm else J['period']
    w = win[0] if win else 6
    print(f'tempo {60 / period:.2f} BPM (period {period:.4f} s)')
    ref = None; t = 0.0
    while t < dur - 1:
        ph = beat_phase(o, t, min(dur, t + w), period)
        ref = ph if ref is None else ref
        print(f'{t:7.2f}  first beat {ph:8.3f}   offset from grid {((ph - ref) / period) % 1:.2f} beats')
        t += w
    print('tempo fit over the whole song (higher is tighter):')
    for k in (-.004, -.002, -.001, 0, .001, .002, .004):
        P = period * (1 + k); p, s = grid_score(o, 0, dur, P)
        print(f'  {60 / P:7.2f} BPM  first beat {p:.3f}  score {s:.0f}')


if __name__ == '__main__':
    main(sys.argv[:])
