"""Independent terminal-voltage solve for a moving capacitor, in SI with microsecond time."""
from pathlib import Path
from types import SimpleNamespace
from hashlib import sha256
from math import pi, sqrt, floor
import argparse
import gzip
import json
import numpy as np
import scipy
from scipy.integrate import solve_ivp

ROOT=Path(__file__).resolve().parents[1]
BASE=json.loads((ROOT/'examples/step.json').read_bytes())
TICKS=(4,8,16,32,64,128,256,512)
RULES=((1504,1),(1504,4),(1536,4),(1696,1))
DELAYS=(0,8,16,24,32,48,64,96,128,256)
REFERENCE=ROOT/'validation/supply-reference.gz'


def cases():
    # Matched source/shunt grid, plus corners at both ends of the SI scales.
    designs=[
        ('step',{}),('step',dict(voltagePct=102)),('ramp',dict(voltagePct=102)),
        ('step',dict(voltagePct=125,dampingMilli=0)),
        ('step',dict(voltagePct=98,dampingMilli=5)),
        ('ramp',dict(voltagePct=106,riseCycles=0.25,dampingMilli=17)),
        ('ramp',dict(voltagePct=101,riseCycles=0.5,dampingMilli=214)),
        ('ramp',dict(voltagePct=125,riseCycles=8,dampingMilli=500)),
        ('step',dict(voltagePct=111,gapUm=0.5,areaUm2=50000,springNpm=0.1,frequencyKHz=500)),
        ('ramp',dict(voltagePct=105,gapUm=8,areaUm2=1000,springNpm=10,frequencyKHz=10,riseCycles=1)),
    ]
    for k,(drive,settings) in enumerate(designs):
        for i,source in enumerate(TICKS):
            for j,shunt in enumerate([0,25,100]):
                index=24*k+3*i+j
                fixed=k<2
                yield {**BASE,**settings},drive,dict(sourceTicks=source,shuntPct=shunt,
                    drainTicks=16 if fixed else TICKS[(i+3*j+5*k)%8],
                    phase=0 if fixed else (index*7)%32,rule=0 if fixed else (index//2)%4,
                    delay=32 if fixed else DELAYS[(index*3)%10])
    for phase in range(32):
        for rule in range(4):
            yield {**BASE,'voltagePct':102},'step',dict(sourceTicks=4,shuntPct=25,drainTicks=16,
                phase=phase,rule=rule,delay=32)
    yield {**BASE,'voltagePct':0},'step',dict(sourceTicks=4,drainTicks=512,shuntPct=0,phase=31,rule=3,delay=256)


def solve(config,drive,settings):
    gap=config['gapUm']*1e-6
    area=config['areaUm2']*1e-12
    stiffness=config['springNpm']
    frequency=config['frequencyKHz']*1000
    omega=2*pi*frequency
    mass=stiffness/omega**2
    viscous=2*(config['dampingMilli']/1000)*sqrt(stiffness*mass)
    c0=8.8541878128e-12*area/gap
    vpi=sqrt(8*stiffness*gap**2/(27*c0))
    bias=config['voltagePct']/100*vpi
    energy=stiffness*gap**2
    shunt=c0*settings['shuntPct']/100
    period=1e6/frequency
    rise=0 if drive=='step' else period*config['riseCycles']
    end=12*period
    rs=settings['sourceTicks']/(512*frequency*c0)
    rd=settings['drainTicks']/(512*frequency*c0)
    threshold,n=RULES[settings['rule']]
    def rhs(t,y,drain):
        x,velocity,voltage,measured=y[:4]
        command=0 if drain else bias if t>=rise else bias*t/rise
        lead=(command-voltage)/(rd if drain else rs)
        plate=c0*gap/(gap-x)
        dc_dx=plate/(gap-x)
        dv=(lead-voltage*dc_dx*velocity)/(plate+shunt)
        force=0.5*dc_dx*voltage**2
        acceleration=(force-viscous*velocity-stiffness*x)/mass
        target=(plate+0.25*c0)/(1.25*c0)
        return np.array([velocity,acceleration,dv,omega*(target-measured),
                         command*lead,0 if drain else lead*lead*rs,
                         lead*lead*rd if drain else 0,viscous*velocity**2])*1e-6
    def stop(t,y):
        return 0.8*gap-y[0]
    stop.direction=-1
    stop.terminal=True
    def peak(t,y):
        return y[1]
    peak.direction=-1
    atol=1e-14*np.array([gap,gap*omega,vpi,1,energy,energy,energy,energy])
    def arc(start,y,drain,until=end):
        result=solve_ivp(lambda t,v:rhs(t,v,drain),(start,until),y,method='DOP853',
            rtol=2e-12,atol=atol,max_step=period/48,events=(stop,peak),dense_output=True)
        if not result.success:
            raise ValueError(result.message)
        return result
    # Force a solver boundary at the command slope discontinuity. Dense
    # polynomials spanning that corner can bias the subsequent voltage.
    initial=arc(0,[0,0,0,1,0,0,0,0],False,rise or end)
    if rise and initial.status==0:
        before=initial
        after=arc(rise,before.y[:,-1],False)
        def piecewise(t):
            if np.ndim(t)==0:
                return before.sol(t) if t<rise else after.sol(t)
            t=np.asarray(t)
            y=np.empty((8,len(t)))
            first=t<rise
            if np.any(first):
                y[:,first]=before.sol(t[first])
            if np.any(~first):
                y[:,~first]=after.sol(t[~first])
            return y
        initial=SimpleNamespace(t=np.r_[before.t,after.t[1:]],status=after.status,sol=piecewise,
            y=np.c_[before.y,after.y[:,1:]],
            t_events=[np.r_[a,b] for a,b in zip(before.t_events,after.t_events,strict=True)])
    def clocks(first,second=None):
        last=second if second is not None else first
        t0=second.t[0] if second is not None else end+1
        keep=lambda t:t<last.t[-1] if last.status==1 else t<=end
        ticks=[j for j in range(settings['phase'],6145,32) if keep(j*period/512)]
        times=np.array(ticks)*period/512
        measured=first.sol(times[times<t0])[3] if np.any(times<t0) else np.array([])
        if second is not None and np.any(times>=t0):
            measured=np.r_[measured,second.sol(times[times>=t0])[3]]
        codes=[max(0,min(8191,floor(1024*z+0.5))) for z in measured]
        count=0
        trip=None
        for tick,code in zip(ticks,codes,strict=True):
            count=count+1 if code>=threshold else 0
            if count==n and trip is None:
                trip=tick
        return trip,codes
    alarm,base_codes=clocks(initial)
    due=None if alarm is None else alarm+settings['delay']
    ts=None if due is None else due*period/512
    cut=ts is not None and (ts<initial.t[-1] or (ts==end and initial.status==0))
    drain=arc(ts,initial.sol(ts),True) if cut and ts<end else None
    def report(switched):
        second=drain if switched else None
        last=second if second is not None else initial
        finish=float(last.t[-1])
        hit=finish if last.status==1 else None
        trip,codes=clocks(initial,second) if switched else (alarm,base_codes)
        assert trip==alarm
        peak_x=max(0,last.y[0,-1])
        for part in [initial,second]:
            if part is None:
                continue
            limit=ts if part is initial and switched else finish
            for t in part.t_events[1]:
                if t<=limit:
                    peak_x=max(peak_x,part.sol(t)[0])
        def state(time):
            part=second if second is not None and time>=ts else initial
            x,speed,voltage,z,work,source_loss,drain_loss,friction=part.sol(time)
            cap=c0*gap/(gap-x)+shunt
            stored=0.5*(stiffness*x*x+mass*speed*speed+cap*voltage*voltage)
            residual=(stored+source_loss+drain_loss+friction-work)/energy
            if abs(residual)>5e-9:
                raise ArithmeticError(residual)
            return [x/gap,speed/(gap*omega),voltage/vpi,cap*voltage/(c0*vpi),z,
                    work/energy,source_loss/energy,drain_loss/energy,friction/energy]
        ticks=set([0,1,8,64,128,256,512,1024,2048,4096])
        if alarm is not None:
            ticks.update([alarm,due-1,due,due+1,due+32])
        probes=[[j,*state(j*period/512)] for j in sorted(ticks) if 0<=j and j*period/512<finish]
        return dict(hitUs=hit,peak=float(peak_x/gap),tripTick=trip,cutTick=due if switched else None,
                    codes=codes,probes=probes,end=state(finish))
    sustain=report(False)
    protect=report(True) if cut else sustain
    return dict(config=config,drive=drive,settings=settings,sustain=sustain,protect=protect)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    rows=[]
    for i,case in enumerate(cases(),1):
        rows.append(solve(*case))
        if i%48==0:
            print(i,'terminal-voltage cases',flush=True)
    report=dict(scipy=scipy.__version__,source=sha256(Path(__file__).read_bytes()).hexdigest(),rows=rows)
    if args.write:
        raw=json.dumps(report,separators=(',',':'),allow_nan=False).encode()
        REFERENCE.write_bytes(gzip.compress(raw,mtime=0))
    else:
        saved=json.loads(gzip.decompress(REFERENCE.read_bytes()))
        assert len(rows)==len(saved['rows'])
        for a,b in zip(rows,saved['rows'],strict=True):
            for field in ['config','drive','settings']:
                assert a[field]==b[field]
            for key in ['sustain','protect']:
                x,y=a[key],b[key]
                for field in ['tripTick','cutTick','codes']:
                    assert x[field]==y[field]
                for field in ['hitUs','peak','probes','end']:
                    if x[field] is None:
                        assert y[field] is None
                    else:
                        np.testing.assert_allclose(x[field],y[field],atol=1e-9,rtol=2e-9)
    print(len(rows),'cases',sum(r['protect']['cutTick'] is not None for r in rows),'switches')


if __name__=='__main__':
    main()
