"""Solve the readout pole independently in SI time using the SciPy motion solution."""
from hashlib import sha256
import json
from math import pi
import subprocess
import numpy as np
import scipy
from scipy.integrate import solve_ivp
from independent import ROOT, independent

EXAMPLE = json.loads((ROOT/'examples/readout.json').read_text(encoding='utf8'))
CASES = [
    ({}, 25, 1),
    ({'voltagePct': 102, 'dampingMilli': 0}, 0, 0),
    ({'voltagePct': 88, 'holdSamples': 2}, 0, 0),
    ({'voltagePct': 98, 'dampingMilli': 0, 'holdSamples': 8}, 10, 16),
    ({'voltagePct': 125, 'riseCycles': 0.25, 'frequencyKHz': 500}, 200, 8),
    ({'voltagePct': 110, 'frequencyKHz': 10, 'holdSamples': 1}, 50, 0.25),
    ({'voltagePct': 92, 'dampingMilli': 0, 'gapUm': 0.5}, 0, 0.5),
    ({'voltagePct': 99, 'areaUm2': 50000, 'springNpm': 10}, 100, 4),
    ({'voltagePct': 106, 'riseCycles': 8, 'holdSamples': 16}, 0, 2),
    ({'voltagePct': 0}, 100, 1)
]


def reference(config, drive, front):
    hit, _, motion, gap = independent(config, drive)
    hz = config['frequencyKHz'] * 1000
    cp = front['parasiticPct'] / 100
    cutoff = hz * front['bandwidthRatio']
    end = 12/hz if hit is None else hit * 1e-6
    ticks = np.arange(12*512+1)/(512*hz)
    if hit is not None:
        ticks = ticks[ticks < end]

    def target(t):
        return (gap/(gap-motion(t)[0]) + cp) / (1+cp)

    if cutoff:
        def derivative(t, y):
            return 2*pi*cutoff*(target(t)-y)
        filtered = solve_ivp(derivative, (0, end), [1.0], method='DOP853', rtol=2e-11,
                             atol=1e-13, max_step=1/(64*hz), dense_output=True)
        if not filtered.success:
            raise ValueError(filtered.message)
        values = filtered.sol(ticks)[0]
    else:
        values = target(ticks)
    codes = np.clip(np.floor(1024*values+0.5), 0, 8191).astype(int)
    return hit, ticks*1e6, codes


def compare(config, drive, front):
    hit, times, codes = reference(config, drive, front)
    code = """
      import {readout} from './src/readout.mjs'
      import {readFileSync} from 'node:fs'
      const {config,drive,front}=JSON.parse(readFileSync(0,'utf8'))
      console.log(JSON.stringify(readout(config,drive,front)))
    """
    result = json.loads(subprocess.check_output(['node','--input-type=module','-e',code], cwd=ROOT,
        input=json.dumps(dict(config=config,drive=drive,front=front)).encode()))
    if (hit is None) != (result['hitUs'] is None) or (hit is not None and abs(hit-result['hitUs'])>1e-5):
        raise ValueError('Stop decision or time differs')
    if len(result['phases']) != 32:
        raise ValueError('Incorrect number of clock phases')
    delta, changed, alarms = 0, 0, []
    n = config['holdSamples']
    for phase, observed in enumerate(result['phases']):
        clock = times[phase::32]
        expected = codes[phase::32]
        if phase != observed['phase'] or len(clock) != len(observed['samples']):
            raise ValueError('Clock count or phase differs')
        streak = longest = 0
        alarm = None
        for i, sample in enumerate(observed['samples']):
            if abs(sample['us'] - clock[i]) > 1e-9:
                raise ValueError('Clock time differs')
            diff = abs(sample['code'] - int(expected[i]))
            delta = max(delta, diff)
            changed += int(diff != 0)
            streak = streak+1 if expected[i] >= 1536 else 0
            longest = max(longest, streak)
            if streak >= n and alarm is None:
                alarm = i
            if sample['count'] != min(streak,n) or sample['alarm'] != (alarm is not None):
                raise ValueError('Streak or latch differs')
        if longest != observed['longest'] or (alarm is None) != (observed['alarmUs'] is None):
            raise ValueError('Verdict differs')
        if alarm is not None and abs(clock[alarm]-observed['alarmUs'])>1e-9:
            raise ValueError('Trip clock differs')
        alarms.append(alarm)
    if changed:
        raise ValueError(f'{changed} clock codes differ, maximum delta {delta}')
    return dict(config=config, drive=drive, front=front, hitUs=hit, clocks=len(times),
                changedCodes=changed, maxCodeDelta=delta, firstAlarmIndices=alarms,
                referenceCodesSha256=sha256(codes.astype('<u2').tobytes()).hexdigest())


def main():
    rows = []
    for override, parasitic, ratio in CASES:
        config = {**EXAMPLE['config'], **override}
        front = dict(parasiticPct=parasitic,bandwidthRatio=ratio)
        for drive in ('step','ramp'):
            rows.append(compare(config,drive,front))
    print(json.dumps(dict(scipy=scipy.__version__, method='DOP853', sequences=32*len(rows),
                          clocks=sum(r['clocks'] for r in rows),
                          changedCodes=sum(r['changedCodes'] for r in rows),
                          maxCodeDelta=max(r['maxCodeDelta'] for r in rows), rows=rows),indent=2))


if __name__ == '__main__':
    main()
