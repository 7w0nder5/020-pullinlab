"""Cross-check the browser engine with an SI-coordinate, adaptive SciPy solution."""
from pathlib import Path
from math import pi, floor, sqrt
import json
import subprocess
import numpy as np
import scipy
from scipy.integrate import solve_ivp

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = json.loads((ROOT / 'examples' / 'step.json').read_text(encoding='utf8'))


def independent(config, drive):
    area = config['areaUm2'] * 1e-12
    gap = config['gapUm'] * 1e-6
    k = config['springNpm']
    f0 = config['frequencyKHz'] * 1000
    mass = k / (2*pi*f0)**2
    damping = 2 * config['dampingMilli']/1000 * sqrt(mass*k)
    epsilon = 8.8541878128e-12
    target = config['voltagePct']/100 * sqrt(8*k*gap**3/(27*area*epsilon))
    ramp = 0 if drive == 'step' else config['riseCycles']/f0

    def equation(t, y):
        x, speed = y
        voltage = target if t >= ramp else target*t/ramp
        force = epsilon*area*voltage**2/(2*(gap-x)**2)
        return speed, (force - damping*speed - k*x)/mass

    def stop(t, y):
        return 0.8*gap - y[0]

    stop.terminal = True
    stop.direction = -1
    solution = solve_ivp(equation, (0,12/f0), (0,0), method='DOP853', rtol=2e-12,
                         atol=(1e-19,1e-13), max_step=1/(64*f0), events=stop,
                         dense_output=True)
    if not solution.success:
        raise ValueError(solution.message)
    endpoint = solution.t[-1]
    hit = endpoint*1e6 if solution.status == 1 else None
    count = 0
    alarm = None
    for j in range(193):
        time = j/(16*f0)
        if hit is not None and time >= endpoint:
            break
        x = solution.sol(time)[0]
        code = floor(1024*gap/(gap-x)+0.5)
        count = count+1 if code >= 1536 else 0
        if count == config['holdSamples'] and alarm is None:
            alarm = time*1e6
    return hit, alarm, solution.sol, gap


def main():
    # No input values from the JavaScript solver are used to integrate the reference.
    configs = [{**REFERENCE, **override} for override in [
        {}, {'voltagePct':91,'dampingMilli':0}, {'voltagePct':92,'dampingMilli':0},
        {'dampingMilli':200}, {'voltagePct':106}, {'voltagePct':0},
        {'voltagePct':125, 'riseCycles':0.25}, {'voltagePct':88,'riseCycles':8},
        {'voltagePct':99,'frequencyKHz':10,'springNpm':0.15,'gapUm':0.75,'areaUm2':40000},
        {'voltagePct':102,'frequencyKHz':500,'dampingMilli':500,'holdSamples':16}
    ]]
    result = []
    for config in configs:
        for drive in ('step','ramp'):
            hit, alarm, curve, gap = independent(config, drive)
            code = """
              import {simulate} from './src/lab.mjs'
              import {readFileSync} from 'node:fs'
              const {config,drive}=JSON.parse(readFileSync(0,'utf8'))
              const r=simulate(config,drive)
              console.log(JSON.stringify([r.hitUs,r.alarmUs,r.points.map(p=>[p.us,p.u])]))
            """
            actual, measured_alarm, points = json.loads(subprocess.check_output(
                ['node','--input-type=module','-e',code],cwd=ROOT,
                input=json.dumps(dict(config=config,drive=drive)).encode()))
            if (hit is None) != (actual is None) or (alarm is None) != (measured_alarm is None):
                raise ValueError((config,drive,hit,actual,alarm,measured_alarm))
            if alarm is not None and abs(alarm-measured_alarm)>1e-9:
                raise ValueError('ADC alarm index differs')
            delta = 0 if hit is None else abs(hit-actual)
            # Compare uniform output points before the independently timed stop.
            t, y = np.array(points[:-1] if hit is not None else points).T
            ref = curve(t*1e-6)[0]/gap
            displacement = float(np.max(np.abs(y - ref)))
            if delta > 1e-5 or displacement > 2e-6:
                raise ValueError((config,drive,delta,displacement))
            result.append(dict(config=config,drive=drive,hitUs=hit,alarmUs=alarm,
                               timeDeltaUs=delta,maxGapError=displacement))
    print(json.dumps(dict(scipy=scipy.__version__,method='DOP853',runs=len(result),
                          maxTimeDeltaUs=max(r['timeDeltaUs'] for r in result),
                          maxGapError=max(r['maxGapError'] for r in result),rows=result),indent=2))


if __name__=='__main__':
    main()
