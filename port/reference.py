"""Independent charge-driven clamped-beam solver with switching events."""
from pathlib import Path
from hashlib import sha256
from argparse import ArgumentParser
import json
import sys
import gzip
import numpy as np
from scipy.integrate import solve_ivp
from scipy.optimize import brentq

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(ROOT))
from motion.reference import basis
from validation.flex import EPS,G,T

REFIT=ROOT/'validation/refit.json'
FAMILIES=json.loads(REFIT.read_bytes())['studies']
PERIOD=2*np.pi
OUTPUT=HERE/'reference.gz'


def setup(model='stretch',lengthUm=240,fit=3,mv=14761,width=1024,shuntPct=25,
          sourceDiv=4,drainDiv=8,dampingMilli=25,count=4):
    return locals()


def trajectory(settings,quad=72,rtol=2e-11):
    m=settings['model']
    fit=settings['fit']
    family=next(r for r in FAMILIES if r['model']==m and r['order']==12)
    ref=[family['full'],*family['held']][fit]
    L=settings['lengthUm']*1e-6
    E=ref['youngGpa']*1e9
    tension=12*ref['stressMpa']*1e6*L**2/(E*T**2)
    gamma=6*(G/T)**2 if m=='stretch' else 0.
    load=6*EPS*(settings['mv']/1000)**2*L**4/(E*T**3*G**3)
    n=settings['count']
    k,j,b,w,center=basis(tension,n,quad)
    viscous=settings['dampingMilli']/500
    shunt=settings['shuntPct']/100
    cut=settings['width']/(1024*settings['sourceDiv'])
    times=np.arange(129)/32
    samples=[]
    evals=0

    # State uses terminal voltage divided by the nonzero source amplitude.
    # For a zero supply both electrical readings are defined to be zero.
    # Derive its slope directly
    # from d(CV)/dt = I. The browser instead steps the total charge.
    def rhs(t,y):
        x=y[:n]
        v=y[n:2*n]
        term=y[2*n]
        gap=1-b@x
        cap=shunt+w@(1/gap)
        grad=(w/gap**2)@b
        jx=j@x
        current=(source-term)/tau
        out=np.empty_like(y)
        out[:n]=v
        out[n:2*n]=(load*term**2*grad-k*x-gamma*(x@jx)*jx)/k[0]-viscous*v
        out[2*n]=(current-term*(grad@v))/cap
        out[-4:]=[2*load*source*current,2*load*tau*current**2*source,
                  2*load*tau*current**2*(1-source),viscous*k[0]*(v@v)]
        return out

    def stop(t,y):
        return center@y[:n]-.8
    stop.terminal=True
    stop.direction=1

    def turn(t,y):
        return center@y[n:2*n]
    turn.direction=-1

    def reading(t,y):
        x=y[:n]
        v=y[n:2*n]
        cap=shunt+w@(1/(1-b@x))
        term=y[2*n]
        mech=(k[0]*(v@v)/2+k@(x*x)/2+gamma*(x@j@x)**2/4)/204.8
        field=load*cap*term**2/204.8
        supplied,drive,drain,loss=y[-4:]/204.8
        return [t,center@x,center@v,cap,term,cap*term,mech,field,supplied,drive,drain,loss,
                mech+field+drive+drain+loss-supplied]

    hit=None
    state=np.zeros(2*n+5)
    samples=[reading(0,state)]
    cut_row=samples[0] if cut==0 else None
    peak=samples[0]
    live=int(settings['mv']>0)
    for start,end,source,div in [(0,cut,live,settings['sourceDiv']),(cut,4,0,settings['drainDiv'])]:
        if start==end:
            continue
        tau=PERIOD/div
        result=solve_ivp(rhs,(start*PERIOD,end*PERIOD),state,method='DOP853',rtol=rtol,atol=rtol*1e-3,
                         dense_output=True,events=(stop,turn))
        if not result.success:
            raise ArithmeticError(result.message)
        evals+=result.nfev
        if result.t_events[0].size:
            hit=float(result.t_events[0][0]/PERIOD)
        # Positive crossings can occur twice inside one accepted step.
        # Check each resolved downward turn, including before a later hit.
        for t,y in zip(result.t_events[1],result.y_events[1],strict=True):
            if stop(t,y)<0:
                continue
            low=np.searchsorted(result.t,t,side='left')-1
            while low>=0 and stop(result.t[low],result.y[:,low])>=0:
                low-=1
            if low<0:
                raise ArithmeticError('Missing stop bracket')
            root=brentq(lambda a:stop(a,result.sol(a)),result.t[low],t,xtol=1e-14)
            hit=root/PERIOD if hit is None else min(hit,root/PERIOD)
            break
        actual=end if hit is None else hit
        for t in times[(times>start)&(times<=actual)]:
            samples.append(reading(t,result.sol(t*PERIOD)))
        for t,y in zip(result.t_events[1],result.y_events[1],strict=True):
            if t/PERIOD>actual:
                break
            r=reading(t/PERIOD,y)
            if r[1]>peak[1]:
                peak=r
        state=result.y[:,-1] if hit is None else result.sol(actual*PERIOD)
        final=reading(actual,state)
        if final[1]>peak[1]:
            peak=final
        if hit is not None:
            break
        if end==cut:
            cut_row=final
    if hit is None and peak[1]>=.8:
        raise ArithmeticError('Unresolved stop')
    return dict(settings=settings,hit=hit,peak=peak,cut=cut_row,final=final,
                samples=samples,evaluations=evals,error=max(abs(r[-1]) for r in samples+[final,peak]))


def levels():
    for model in ['stress','stretch']:
        for length in (220,240,280,300):
            for val,fit,width,shunt,src,drain,damp in [
                (14761,3,1024,25,4,8,25),(18000,1,1533,0,8,2,0),
                (12000,0,3277,25,4,16,25),(21000,5,2048,100,2,4,100),
                (24000,9,8192,0,2,32,25),(10000,6,1215,50,16,1,50)]:
                for n in (2,4):
                    yield setup(model,length,fit,val,width,shunt,src,drain,damp,n)

    # The cut is at 1533/8192 periods, strictly between integrator ticks.
    for n in (2,4,6,8,12):
        for div in (1,2,4,8,16,32):
            if div==2 and n in (2,4):
                continue
            yield setup('stretch',300,1,18000,1533,0,8,div,0,n)


    yield setup(mv=0)
    yield setup(width=0)
    yield setup(mv=0,width=0,shuntPct=200,count=6)
    yield setup(mv=1000,width=8192,sourceDiv=2,model='stress',count=2)
    for mv in (14430,14431,14432):
        yield setup('stretch',300,1,mv,2192,0,8,2,0,4)


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    paths=[REFIT,ROOT/'data/processed/beam-2012.json',ROOT/'motion/reference.py',ROOT/'validation/flex.py',Path(__file__).resolve()]
    sources={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in paths}
    cases=[]
    for setup_row in levels():
        row=trajectory(setup_row)
        cases.append(row)
        if len(cases)%16==0:
            print('runs',len(cases),'samples',sum(len(x['samples']) for x in cases),flush=True)
    result=dict(schema=1,sources=sources,cases=cases)
    if args.write:
        OUTPUT.write_bytes(gzip.compress(json.dumps(result,separators=(',',':'),allow_nan=False).encode(),mtime=0))
    else:
        saved=json.loads(gzip.decompress(OUTPUT.read_bytes()))
        assert saved['sources']==sources
        for a,b in zip(cases,saved['cases'],strict=True):
            assert a['settings']==b['settings']
            for k in ('hit','cut','peak','final','samples'):
                if a[k] is None:
                    assert b[k] is None
                else:
                    np.testing.assert_allclose(a[k],b[k],rtol=0,atol=3e-8)
    print('hits',sum(r['hit'] is not None for r in cases),
          'after cut',sum(r['hit'] is not None and r['cut'] is not None for r in cases),
          'maximum residual',max(r['error'] for r in cases))


if __name__=='__main__':
    main()
