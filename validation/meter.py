"""Independent gap-domain inversion from a precharge and an ideal charge redistribution."""
from pathlib import Path
from hashlib import sha256
from itertools import product
from math import exp, floor
from argparse import ArgumentParser
import json
import numpy as np
import scipy
from scipy.optimize import brentq

REFERENCE=Path(__file__).with_name('meter.json')


def sweep():
    codes,edges=sha256(),sha256()
    counts={'falling':0,'rising':0,'folded':0,'resolved':0}
    position=np.arange(801)/1000
    total=shared=cuts=0
    rows=[]
    for duration,rc,hold,extra in product(range(1,32),[1,2,4,8,16,32],[.25,.5,1,2,4,8,16],[0,25,100]):
        # g is the remaining fraction of gap. All capacitances are in units of Cs(0).
        p=extra/100
        def voltage(g):
            t=duration*g/(rc*(1+p*g))
            return (1-np.exp(-t))*(1+p*g)/(1+(p+hold)*g)
        def derivative(g):
            t=duration*g/(rc*(1+p*g))
            return (duration/rc*exp(-t)*(1+(p+hold)*g)/(1+p*g)-hold*(1-exp(-t)))
        if derivative(1)>=0:
            gmax=1
            counts['falling']+=1
        elif derivative(.2)<=0:
            gmax=.2
            counts['rising']+=1
        else:
            gmax=brentq(derivative,.2,1,xtol=1e-15)
            counts['folded']+=1
        scale=1024/voltage(1.)
        raw=voltage(1-position)*scale
        code=np.floor(raw+.5).astype('<u2')
        codes.update(code.tobytes())
        top=voltage(gmax)*scale
        highest=floor(top+.5)
        last=int(code[-1])
        # Traverse the stroke from left to right, recording every half-integer
        # boundary and which of its neighbours owns the boundary.
        rising=np.arange(1024,highest)
        falling=np.arange(highest-1,last-1,-1)
        lower=np.concatenate([rising,falling])
        direction=np.arange(len(lower))<len(rising)
        left=np.where(direction,1.,.2)
        right=np.full_like(left,float(gmax))
        requested=(lower+.5)/scale
        for _ in range(50):
            mid=(left+right)/2
            side=voltage(mid)<requested
            left=np.where(side,mid,left)
            right=np.where(side,right,mid)
        u=1-(left+right)/2
        assert np.all(np.diff(u)>0)
        assert highest<8191 and min(last,1024)>0
        n=highest-min(last,1024)+1
        both=len(lower)+1-n
        counts['resolved']+=int(both>0)
        total+=n
        shared+=both
        cuts+=len(lower)
        # Shared code labels are present twice in this traversal.
        table=np.stack([lower,direction,np.floor(1e6*u+.5)],axis=-1).astype('<u4')
        edges.update(table.tobytes())
        rows.append([1-gmax,float(top),last,highest])
    return dict(source=sha256(Path(__file__).read_bytes()).hexdigest(),scipy=scipy.__version__,
                numpy=np.__version__,counts=counts,total=total,shared=shared,cuts=cuts,rows=rows,
                positions=len(rows)*len(position),codes=codes.hexdigest(),edges=edges.hexdigest())


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    report=sweep()
    if parser.parse_args().write:
        REFERENCE.write_text(json.dumps(report,separators=(',',':'),allow_nan=False)+'\n',encoding='utf8')
    else:
        saved=json.loads(REFERENCE.read_bytes())
        for key in ['source','counts','total','shared','cuts','positions','codes','edges']:
            assert saved[key]==report[key],key
        np.testing.assert_allclose(saved['rows'],report['rows'],atol=5e-10,rtol=0)
    print({k:v for k,v in report.items() if k!='rows'})

