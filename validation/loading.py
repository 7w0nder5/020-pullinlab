"""Physical-unit voltage integration of a periodically switched sense electrode."""
from argparse import ArgumentParser
from hashlib import sha256
from itertools import product
from math import exp, floor, pi, sqrt
from pathlib import Path
import gzip
import json
import numpy as np
import scipy
from scipy.integrate import solve_ivp

ROOT=Path(__file__).resolve().parents[1]
REFERENCE=ROOT/'validation/loading-reference.gz'
DEFAULT=json.loads((ROOT/'examples/step.json').read_bytes())


def experiments():
    circuits=[
        (8,4,4,25,25,20),
        (16,2,4,25,50,40),
        (31,1,4,25,100,100),
        (1,32,.25,100,10,5),
        (20,2,4,25,25,40),
        (17,8,16,0,100,80),
        (3,16,1,100,100,60),
        (31,4,.5,0,50,30),
        (12,1,8,25,50,100),
        (28,32,2,25,100,100),
    ]
    designs=[
        ('step',{}),('ramp',{}),('step',dict(voltagePct=92)),('step',dict(voltagePct=0)),
        ('ramp',dict(voltagePct=98)),('step',dict(voltagePct=125,dampingMilli=0)),
        ('ramp',dict(voltagePct=102,riseCycles=.25,dampingMilli=300)),
        ('ramp',dict(voltagePct=100,riseCycles=8,dampingMilli=500)),
        ('step',dict(voltagePct=89,dampingMilli=0,gapUm=.5,areaUm2=50000,springNpm=.1,frequencyKHz=500)),
        ('ramp',dict(voltagePct=108,riseCycles=.5,dampingMilli=5,gapUm=8,areaUm2=1000,springNpm=10,frequencyKHz=10)),
    ]
    for (i,(drive,patch)),(j,values) in product(enumerate(designs),enumerate(circuits)):
        meter=dict(zip(['trackTicks','senseTicks','holdRatio','parasiticPct','areaPct','biasPct'],values,strict=True))
        meter.update(positionMilli=300,code=None)
        phases=range(32) if (i,j) in [(2,1),(4,4)] else [0 if i==j or j==0 else (11*i+7*j)%32]
        for phase in phases:
            yield {**DEFAULT,**patch},drive,meter,phase


def solve(config,drive,circuit,phase,connected):
    # SI units, independent time coordinate in ticks. Integrate the actual
    # voltage at a moving node with the motional current V dC/dt.
    gap=config['gapUm']*1e-6
    drive_area=config['areaUm2']*1e-12
    stiffness=config['springNpm']
    omega=2*pi*config['frequencyKHz']*1e3
    sec=2*pi/omega/512
    mass=stiffness/omega**2
    drag=2*sqrt(stiffness*mass)*config['dampingMilli']/1000
    energy=stiffness*gap**2
    eps_area=8.8541878128e-12*drive_area
    vpi=sqrt(8*stiffness*gap**3/(27*eps_area))
    supply=config['voltagePct']*vpi/100
    rise=config['riseCycles']*512 if drive=='ramp' else 0
    sense=eps_area*circuit['areaPct']/100
    c0=sense/gap
    stray=c0*circuit['parasiticPct']/100
    hold=c0*circuit['holdRatio']
    bias=vpi*circuit['biasPct']/100
    resistance=circuit['senseTicks']*sec/c0
    length=circuit['trackTicks']
    def static(cap):
        return bias*(1-exp(-length*sec/(resistance*cap)))*cap/(cap+hold)
    gain=1024/static(c0+stray)
    def derivative(t,y):
        x,speed,voltage=y[:3]
        current=(bias-voltage)/resistance if active else 0
        g=gap-x
        dv=(current-voltage*speed*sense/g**2)/(sense/g+stray)
        source=supply if t>=rise else supply*t/rise
        fd=eps_area*source**2/(2*g**2)
        fs=sense*voltage**2/(2*g**2)
        acceleration=(fd+fs-stiffness*x-drag*speed)/mass
        return np.array([speed,acceleration,dv,fd*speed,fs*speed,drag*speed**2,
                         current*bias,current**2*resistance])*sec
    def stop(t,y):
        return y[0]-.8*gap
    stop.direction=1
    stop.terminal=True
    def maximum(t,y):
        return y[1]
    maximum.direction=-1
    def adc(x):
        return min(8191,max(0,floor(x+.5)))
    y=np.zeros(8)
    active=False
    start=0
    hits=None
    peak=shared=drained=0
    samples=[]
    full=12*512
    grid={full}
    if 0<rise<full:
        grid.add(int(rise))
    if connected:
        grid.update(range(phase,full,32))
        grid.update(range(phase+length,full+1,32))
    tolerances=np.array([gap,omega*gap,vpi,*([energy]*5)])*2e-14
    for target in sorted(grid):
        if target>start:
            sol=solve_ivp(derivative,(start,target),y,rtol=3e-12,atol=tolerances,
                          method='DOP853',events=[stop,maximum],max_step=16)
            if not sol.success:
                raise RuntimeError(sol.message)
            y=sol.y[:,-1].copy()
            for value in sol.y_events[1]:
                peak=max(peak,float(value[0]/gap))
            peak=max(peak,float(y[0]/gap))
            if sol.t_events[0].size:
                hits=float(sol.t[-1])
                break
        start=target
        if not connected or target<phase:
            continue
        if (target-phase)%32==length:
            cap=sense/(gap-y[0])+stray
            held=y[2]*cap/(cap+hold)
            q=y[2]*cap
            shared+=.5*q*(y[2]-held)
            drained+=.5*q*held
            samples.append([target,adc(gain*held),adc(gain*static(cap)),float(y[0]/gap),float(y[1]/(omega*gap)),
                            float(y[2]/vpi),float(held/vpi)])
            y[2]=0
            active=False
        if (target-phase)%32==0 and target<full:
            active=True
    x,speed,voltage,drive_work,sense_work,loss,work,heat=y
    stored=.5*(sense/(gap-x)+stray)*voltage**2
    mechanical=.5*(mass*speed**2+stiffness*x**2)
    residual=(stored+mechanical+heat+loss+shared+drained-drive_work-work)/energy
    if abs(residual)>2e-9:
        raise ArithmeticError(residual)
    return dict(hitTick=hits,peak=peak,active=active,samples=samples,
                end=[x/gap,speed/(omega*gap),voltage/vpi,
                     *[z/energy for z in [drive_work,sense_work,loss,work,heat,shared,drained,stored,mechanical]]])


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    rows=[]
    controls={}
    for config,drive,circuit,phase in experiments():
        label=(drive,tuple(config.items()))
        if label not in controls:
            controls[label]=solve(config,drive,circuit,phase,False)
        rows.append(dict(config=config,drive=drive,meter=circuit,phase=phase,off=controls[label],
                         on=solve(config,drive,circuit,phase,True)))
        if len(rows)%16==0:
            print(len(rows),'matched trials',flush=True)
    report=dict(source=sha256(Path(__file__).read_bytes()).hexdigest(),scipy=scipy.__version__,rows=rows)
    if args.write:
        REFERENCE.write_bytes(gzip.compress(json.dumps(report,allow_nan=False,separators=(',',':')).encode(),mtime=0))
    else:
        original=json.loads(gzip.decompress(REFERENCE.read_bytes()))
        assert original['source']==report['source']
        for a,b in zip(rows,original['rows'],strict=True):
            for key in ['config','drive','meter','phase']:
                assert a[key]==b[key]
            for mode in ['off','on']:
                x,y=a[mode],b[mode]
                assert x['active']==y['active']
                assert [v[:3] for v in x['samples']]==[v[:3] for v in y['samples']]
                for key in ['peak','hitTick','end','samples']:
                    if x[key] is None:
                        assert y[key] is None
                    else:
                        np.testing.assert_allclose(x[key],y[key],atol=2e-9,rtol=1e-10)
    print(len(rows),'pairs',sum(len(r['on']['samples']) for r in rows),'readings')

