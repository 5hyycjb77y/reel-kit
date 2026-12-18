"""Strong drum hits from a song map (made by beats.py).

  python3 tools/hits.py song.json [--from S] [--to S] [--thr 8] [--gap 0.2] [--write]

Prints the hits as a Python list you can paste into edl.py (HITS = [...]), with each hit's strength
as a multiple of the song's median onset. --write stores them back in song.json under "hits".
Raise --thr for fewer, harder hits; --gap is the shortest time between two hits.
Python 3 standard library only.
"""
import json, sys

RATE = 100  # envelope frames per second (10 ms)


def onset(J):
    """Kick onsets plus a share of the high band (snare, hats)."""
    return [k + h * 0.6 for k, h in zip(J['kickFlux'], J['hiFlux'])]


def find_hits(J, t0=0.0, t1=None, thr=8.0, gap=0.2):
    o = onset(J)
    t1 = len(o) / RATE if t1 is None else t1
    srt = sorted(o)
    med = srt[len(srt) // 2] or (sum(o) / max(1, len(o))) or 1
    g = int(gap * RATE)
    pk = []
    for i in range(max(1, int(t0 * RATE) + 1), min(len(o) - 1, int(t1 * RATE) - 1)):
        if o[i] > thr * med and o[i] >= o[i - 1] and o[i] >= o[i + 1]:
            if pk and i - pk[-1][0] < g:
                if o[i] > pk[-1][1]:
                    pk[-1] = (i, o[i])
            else:
                pk.append((i, o[i]))
    return [dict(t=round(i / RATE, 2), strength=round(v / med, 1)) for i, v in pk]


def main(argv):
    def opt(name, default):
        if name in argv:
            i = argv.index(name); v = argv[i + 1]; del argv[i:i + 2]; return float(v)
        return default
    write = '--write' in argv
    if write:
        argv.remove('--write')
    t0, t1, thr, gap = opt('--from', 0.0), opt('--to', None), opt('--thr', 8.0), opt('--gap', 0.2)
    if len(argv) < 2:
        sys.exit(__doc__)
    J = json.load(open(argv[1]))
    hits = find_hits(J, t0, t1, thr, gap)
    print(f'{len(hits)} hits between {t0:.2f} and {t1 if t1 is not None else J["duration"]:.2f} s (thr {thr}, gap {gap} s)')
    print('strength:', ' '.join(f"{h['t']:.2f}:{h['strength']:.0f}" for h in hits))
    print('HITS = [' + ', '.join(f"{h['t']:.2f}" for h in hits) + ']')
    if write:
        J['hits'] = hits
        json.dump(J, open(argv[1], 'w'))
        print('wrote hits to', argv[1])


if __name__ == '__main__':
    main(sys.argv[:])
