"""Independent voltage formulation of two moving samples per clock frame."""
from argparse import ArgumentParser
from hashlib import sha256
from math import expm1, floor, pi
from pathlib import Path
import gzip
import json
import struct
import numpy as np
from scipy import __version__ as scipy_version
from scipy.integrate import solve_ivp

ROOT=Path(__file__).resolve().parents[1]
REFERENCE=ROOT/'validation/burst-reference.gz'
DEFAULT=json.loads((ROOT/'examples/step.json').read_bytes())


def experiments():
    for wave,voltage,damping,rise,area,bias,phases in [
        ('step',96,25,4,25,20,range(32)),
        ('ramp',96,25,4,25,20,[0,1,2,3,30,31]),
        ('step',92,25,4,50,40,[0,12,31]),
        ('step',90,0,4,10,5,[0,9,31]),
        ('step',0,25,4,100,100,[0,1,30,31]),
        ('step',125,0,4,100,100,[0,15,31]),
        ('ramp',100,500,8,25,20,[0,2,31]),
        ('ramp',103,210,.25,50,60,[0,27]),
        ('ramp',97,25,4,25,20,[0,5,19,31]),
        ('ramp',0,0,0,10,5,[0,1,2,3,31])
    ]:
        config={**DEFAULT,'voltagePct':voltage,'dampingMilli':damping,'riseCycles':rise}
        for phase in phases:
            for order in ('AB','BA'):
                yield dict(config=config,drive=wave,phase=phase,areaPct=area,biasPct=bias,order=order)


def solve(config,drive,phase,areaPct,biasPct,order):
    # Independent variable in clock ticks. Integrate the probe voltage
    # divided by its supply, with the motional current retained.
    omega=2*pi/512
    rise=config['riseCycles']*512 if drive=='ramp' else 0
    amplitude=config['voltagePct']/100
    viscous=config['dampingMilli']/500
    probe=areaPct/100*(biasPct/100)**2
    def rhs(t,state):
        u,w,z,_=state
        gap=1-u
        c=1/gap+.25
        dz=((1-z)/4-z*w/gap**2)/c if charging else 0
        drive_force=amplitude**2*min(1,t/rise)**2 if rise else amplitude**2
        accel=(4/27*(drive_force+probe*z*z)/gap**2-u)*omega**2-viscous*w*omega
        return [w,accel,dz,8/27*probe*(1-z)/4 if charging else 0]
    def stop(t,state):
        return state[0]-.8
    stop.terminal=True
    stop.direction=1
    def adc(value):
        return min(8191,max(0,floor(value+.5)))
    def gate(start,length):
        nonlocal state,charging,end
        charging=bool(length)
        finish=start+(length or 1)
        target=min(finish,6144)
        times=[rise,target] if start<rise<target else [target]
        for t in times:
            sol=solve_ivp(rhs,(start,t),state,rtol=2e-12,atol=[1e-14,1e-16,1e-14,1e-14],
                          method='DOP853',events=stop)
            if not sol.success:
                raise RuntimeError(sol.message)
            state=sol.y[:,-1].copy()
            end=float(sol.t[-1])
            if sol.t_events[0].size:
                return False
            start=t
        if length and target==finish:
            u,w,z,_=state
            c=1/(1-u)+.25
            gain=1024*5.25/(-1.25*expm1(-length/5))
            moving=gain*z*c/(c+4)
            static=gain*(-expm1(-length/(4*c)))*c/(c+4)
            samples.append([target,length,adc(moving),adc(static),u,w/omega,z,moving,static])
            state[2]=0
            charging=False
        return True
    state=np.zeros(4)
    charging=False
    end=0
    samples=[]
    widths={'A':1,'B':29}
    pattern=(widths[order[0]],0,widths[order[1]],0)
    windows=[0]*phase+list(pattern)*192
    for length in windows:
        if end==6144:
            break
        if not gate(int(end),length):
            break
    return dict(tick=end,active=charging,samples=samples,final=list(state))


def check_pairs(samples,table):
    # Compare every offset combination against the independent wire image.
    counts=[0]*3
    for i in range(1,len(samples),2):
        a,b=sorted(samples[i-1:i+1],key=lambda row:row[1])
        target=samples[i][4]*65536
        for x in range(a[2]-1,a[2]+2):
            for y in range(b[2]-1,b[2]+2):
                limits=table.get((x,y))
                if limits is None:
                    counts[0]+=1
                elif limits[0]<=target<=limits[1]:
                    counts[1]+=1
                else:
                    counts[2]+=1
    return counts


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    stream=(ROOT/'decoder/expected.bin').read_bytes()
    table={(x,y):(lo,hi) for x,y,lo,hi in struct.iter_unpack('>HHHH',stream[8:])}
    assert stream[:8]==b'PL20D001' and len(table)==3636
    rows=[]
    for item in experiments():
        result=solve(**item)
        rows.append(dict(**item,**result,counts=check_pairs(result['samples'],table)))
        if len(rows)%16==0:
            print(len(rows),'simulations',flush=True)
    report=dict(source=sha256(Path(__file__).read_bytes()).hexdigest(),
                stream=sha256(stream).hexdigest(),scipy=scipy_version,rows=rows)
    if args.write:
        REFERENCE.write_bytes(gzip.compress(json.dumps(report,allow_nan=False,separators=(',',':')).encode(),mtime=0))
    else:
        old=json.loads(gzip.decompress(REFERENCE.read_bytes()))
        for key in ['source','stream']:
            assert old[key]==report[key]
        for a,b in zip(rows,old['rows'],strict=True):
            for key in ['config','drive','phase','areaPct','biasPct','order','active','counts']:
                assert a[key]==b[key],key
            assert [s[:4] for s in a['samples']]==[s[:4] for s in b['samples']]
            for key in ['tick','final','samples']:
                np.testing.assert_allclose(a[key],b[key],atol=2e-9,rtol=1e-10)
    print(len(rows),'simulations',sum(len(r['samples']) for r in rows),'samples',
          np.sum([r['counts'] for r in rows],axis=0))

