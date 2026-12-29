"""Check the full threshold grid with SI integration and phase-wise erosion.

Run python -B validation/design.py. Use --write to save evidence after review.
The Python path takes the 32-phase clocks from the independent DOP853 solver.
It never uses JS first-trip indices or the JS optimizer to compute outcomes.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from paired import EXPECTED_FRONTS, PHASES, solve_fronts


BASE = Path(__file__).resolve().parent
LEVELS = np.arange(1152, 2177, 32)
BUDGETS = [0, 0.3125, 0.625, 1.25, 2.5]
GROUPS = {'tuning': [0, 10, 25, 50, 100, 200], 'holdout': [5, 17, 37, 75, 150]}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def peak_codes(values, end):
    """Maximum completed-window minimum by phase through, but excluding, end."""
    valid = values[:end]
    extra = (-len(valid)) % PHASES
    padded = np.pad(valid, (0, extra), constant_values=0)
    return padded.reshape((-1, PHASES)).max(axis=0, initial=0)


def accumulate(hist, codes, ticks, stop):
    # A deadline applies to the final sample. Truncating the signal first and
    # testing whether any full N-clock window fits avoids a first-trip search.
    if stop is None:
        cuts = [(0, len(ticks))]
    else:
        cuts = [(b+1, np.searchsorted(ticks, stop-budget*1e-6, side='right'))
                for b, budget in enumerate(BUDGETS)]
    windows = codes.copy()
    for i in range(16):
        if i:
            shift = PHASES * i
            windows[shift:] = np.minimum(windows[shift:], codes[:-shift])
            windows[:shift] = 0
        for key, end in cuts:
            peaks = peak_codes(windows, end)
            # Histogram of how many thresholds each peak attained.
            bins = np.searchsorted(LEVELS, peaks, side='right')
            hist[key, i] += np.bincount(bins, minlength=len(LEVELS)+1)


def check_group(study, key):
    split = study[key]
    require(split['dampingMilli'] == GROUPS[key], 'Damping split differs')
    hist = np.zeros((4, 1+len(BUDGETS), 16, len(LEVELS)+1), dtype=np.int64)
    rows = []
    hits = clears = clock_count = 0
    for damping in GROUPS[key]:
        for bias in range(80, 111):
            for drive in ('step', 'ramp'):
                config = dict(study['defaults'], dampingMilli=damping, voltagePct=bias)
                stop_us, ticks, codes = solve_fronts(config, drive)
                stop = None if stop_us is None else stop_us*1e-6
                if stop is None:
                    clears += PHASES
                else:
                    hits += PHASES
                digest = hashlib.sha256()
                for h, stream in enumerate(codes):
                    accumulate(hist[h], stream, ticks, stop)
                    digest.update(stream.tobytes(order='C'))
                    clock_count += len(stream)
                rows.append(dict(dampingMilli=damping, voltagePct=bias, drive=drive,
                                 codesSha256=digest.hexdigest()))
        print(key, damping, len(rows), 'traces checked', flush=True)
    require(hits == split['hits'] and clears == split['clears'], 'Stop totals differ')
    require(len(split['profiles']) == 4, 'Expected four profiles')
    for i, profile in enumerate(split['profiles']):
        counts = np.cumsum(hist[i, :, :, ::-1], axis=2)[:, :, ::-1][:, :, 1:]
        false, detected = counts[0], counts[1]
        expected = dict(falseAlarms=false.ravel().tolist(),
                        misses=(hits-detected).ravel().tolist(),
                        late=[(detected-timely).ravel().tolist() for timely in counts[1:]])
        for field, array in expected.items():
            if profile[field] != array:
                changed = np.argwhere(np.array(profile[field]) != np.array(array))
                raise ValueError(f'{key} profile {i} {field} differs at {changed[:10]}')
    return dict(hits=hits, clears=clears, codes=clock_count, traces=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    raw = (BASE/'design.json').read_bytes()
    data = json.loads(raw)
    require(data['thresholds'] == LEVELS.tolist(), 'Thresholds differ')
    require(data['resolution'] == 1024, 'Unexpected design integration resolution')
    require(data['leadUs'] == BUDGETS and data['phases'] == PHASES, 'Budgets or phases differ')
    require(data['fronts'] == list(EXPECTED_FRONTS), 'Profiles differ')
    proof = dict(studySha256=hashlib.sha256(raw).hexdigest(),
                 method='DOP853, strided minima and deadline-truncated peak histograms',
                 groups={key: check_group(data, key) for key in GROUPS})
    target = BASE/'design-reference.json'
    if args.write:
        target.write_bytes((json.dumps(proof, indent=2)+'\n').encode())
    else:
        require(proof == json.loads(target.read_bytes()), 'Archived evidence differs')
    print('All profile, threshold, persistence and deadline counts agree.')


if __name__ == '__main__':
    main()
