"""Exact unbiased mode functions and an adaptive time solver for section 36."""
from pathlib import Path
from argparse import ArgumentParser
from hashlib import sha256
import sys
import gzip
import json
import numpy as np
from numpy.polynomial.legendre import leggauss
from scipy.optimize import brentq
from scipy.integrate import solve_ivp

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(ROOT))
from validation.flex import SOURCE,REPORT,EPS,G,T

TARGET=HERE/'motion.gz'
LEVELS=[(900,0),(910,25),(960,25),(1060,200)]
CHECKS=[(924,25),(925,25)]
PERIOD=2*np.pi

def basis(p,n,quad):
    # Even modes of w'''' - p w'' = k w satisfy the two clamp conditions.
    # The derivative condition gives one scalar root per interval below.
    def f(b):
        a=np.sqrt(b*b+p)
        return b*np.sin(b/2)+a*np.tanh(a/2)*np.cos(b/2)
    b=np.array([brentq(f,(2*j+1)*np.pi,(2*j+2)*np.pi,xtol=2e-14) for j in range(n)])
    a=np.sqrt(p+b*b)
    k=a*a*b*b
    xi,w=leggauss(quad)
    # Half beam with both halves in the weights.
    w=w/2
    r=(xi-1)/4
    ratio=np.cos(.5*b)/np.cosh(.5*a)
    phi=np.cos(np.outer(r,b))-np.cosh(np.outer(r,a))*ratio
    d=-np.sin(np.outer(r,b))*b-np.sinh(np.outer(r,a))*ratio*a
    scale=np.sign(phi[0])/np.sqrt(w@(phi*phi))
    d*=scale
    phi*=scale
    center=(1-ratio)*scale
    np.testing.assert_allclose((phi.T*w)@phi,np.eye(n),atol=3e-12,rtol=0)
    return k,(d.T*w)@d,phi,w,center

def physical(ref,fit):
    length=ref['lengthUm']*1e-6
    young=fit['youngGpa']*1e9
    p=12*fit['stressMpa']*1e6*length**2/(young*T*T)
    gamma=6*(G/T)**2 if ref['model']=='stretch' else 0
    load=6*EPS*ref['voltage']**2*length**4/(young*T**3*G**3)
    return p,gamma,load

def trajectory(ref,fit,n,voltage,damping,quad=64,rtol=3e-11):
    p,gamma,critical=physical(ref,fit)
    k,j,b,w,center=basis(p,n,quad)
    drive=critical*(voltage/1000)**2
    viscous=2*damping/1000
    def slope(t,y):
        x=y[:n]
        v=y[n:2*n]
        gap=1-b@x
        jx=j@x
        f=drive*((w/gap**2)@b)-k*x-gamma*(x@jx)*jx
        out=np.empty_like(y)
        out[:n]=v
        out[n:2*n]=f/k[0]-viscous*v
        out[-1]=viscous*k[0]*(v@v)
        return out
    def stop(t,y):
        return center@y[:n]-.8
    stop.direction=1
    stop.terminal=True
    times=np.arange(4*32+1)*PERIOD/32
    result=solve_ivp(slope,(0,4*PERIOD),np.zeros(2*n+1),t_eval=times,
                     events=stop,method='DOP853',rtol=rtol,atol=rtol*1e-3)
    if not result.success:raise ArithmeticError(result.message)
    hit=float(result.t_events[0][0]/PERIOD) if result.t_events[0].size else None
    x=result.y[:n]
    v=result.y[n:2*n]
    u=center@x
    speed=center@v
    cap=w@(1/(1-b@x))
    loss=result.y[-1]/204.8
    error=(k[0]*(v*v).sum(axis=0)/2+k@(x*x)/2+
           gamma*((j@x)*x).sum(axis=0)**2/4-drive*(cap-1))/204.8+loss
    return dict(count=n,voltagePermille=voltage,dampingMilli=damping,hit=hit,
                error=float(np.max(np.abs(error))),evaluations=result.nfev,
                readings=np.column_stack((u,speed,cap,loss)).tolist())

def inputs():
    fits={r['model']:r['full'] for r in json.loads(SOURCE.read_bytes())['models']}
    for ref in json.loads(REPORT.read_bytes())['rows']:
        yield ref,fits[ref['model']]

def simulate():
    files=[SOURCE,REPORT,ROOT/'validation/flex.py',Path(__file__).resolve()]
    result=dict(schema=1,sources={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in files},
                families=[])
    for ref,fit in inputs():
        cases=[]
        for v,d in LEVELS:
            for n in (1,4):
                cases.append(trajectory(ref,fit,n,v,d))
        if ref['lengthUm']==240 and ref['model']=='stretch':
            for v,d in CHECKS:
                for n in (1,2,3,4,6,8,12,16):
                    row=trajectory(ref,fit,n,v,d,96)
                    print(n,v,row['hit'],row['error'],flush=True)
                    cases.append(row)
        print(ref['model'],ref['lengthUm'],sum(r['evaluations'] for r in cases),flush=True)
        result['families'].append(dict(model=ref['model'],lengthUm=ref['lengthUm'],cases=cases))
    return result

if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    data=simulate()
    if args.write:
        TARGET.write_bytes(gzip.compress(json.dumps(data,separators=(',',':')).encode(),mtime=0))
    else:
        saved=json.loads(gzip.decompress(TARGET.read_bytes()))
        assert saved['sources']==data['sources']
        for a,b in zip(saved['families'],data['families'],strict=True):
            assert (a['model'],a['lengthUm'])==(b['model'],b['lengthUm'])
            for r,s in zip(a['cases'],b['cases'],strict=True):
                for key in ['count','voltagePermille','dampingMilli']:assert r[key]==s[key]
                if r['hit'] is None:assert s['hit'] is None
                else:assert abs(r['hit']-s['hit'])<1e-8
                np.testing.assert_allclose(r['readings'],s['readings'],atol=1e-8,rtol=0)
    rows=[r for f in data['families'] for r in f['cases']]
    print(len(rows),'trajectories',sum(len(r['readings']) for r in rows),'samples',
          max(r['error'] for r in rows),'maximum energy residual')
