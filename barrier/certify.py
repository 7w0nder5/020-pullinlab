"""Search for beam energy multipliers, then check them with rational arithmetic."""
import argparse
import json
from fractions import Fraction as F
from pathlib import Path
from math import isqrt, sqrt
from hashlib import sha256
from scipy.optimize import minimize

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
MATERIAL=ROOT/'validation/beam-reference.json'
DEVICE=ROOT/'data/processed/beam-2012.json'
TARGET=HERE/'bounds.json'
MICRO=10**6
SCALE=10**12

def params(model,fit,length):
    geometry=json.loads(DEVICE.read_text('utf-8'))['measurement']
    h=F(geometry['thicknessNm'],10**9)
    gap=F(geometry['gapNm'],10**9)
    beam=F(length,10**6)
    young=fit['youngGpa']*10**9
    stress=fit['stressMpa']*10**6
    p=12*stress*beam**2/(young*h**2)
    gamma=6*(gap/h)**2 if model=='stretch' else F(0)
    per_mv=6*F('8.8541878128e-12')*beam**4/(young*h**3*gap**3*10**6)
    return p,gamma,per_mv

def integral(a):
    return F(sum((2*SCALE*a**i)//((2*i+1)*(2*i+3)) for i in range(48)),SCALE)

def upper_root(r):
    rr=r*SCALE**2
    u=isqrt(rr.numerator//rr.denominator)
    return F(u+int(u*u<rr),SCALE)

def certify(physical,a,j,settings):
    p,gamma,per_mv=physical
    c,d,l,s0=(F(i,MICRO) for i in settings)
    assert c>=0 and d>=0 and 0<l<=F(1,2) and s0>=4
    m=2*l/3
    n=2*l/5
    # Integral of the squared clamp kernel over both ends.
    coeff=2*(l**5/1296+c*l**4/144+c*c*l**3/63)
    u=upper_root(192*coeff)
    e=96+2*p+gamma*a*a*(2*s0-s0*s0/4)
    f=1-4*c*j+4*c*c+2*d*(u-m)+n*d*d
    assert e>0 and f>0
    # The three inequalities are linear in the squared voltage.
    limit=e/f
    if d*u>0:limit=min(limit,96/(d*u))
    if c>0:limit=min(limit,(p+gamma*a*a*s0)/(2*c*c))
    squared=limit*a*(1-a)/per_mv
    mv=isqrt(squared.numerator//squared.denominator)
    def valid(v):
        load=per_mv*v*v/(a*(1-a))
        return load*d*u<=96 and load*c*c<=(p+gamma*a*a*s0)/2 and load*f<e
    if not valid(mv):mv-=1
    assert valid(mv) and not valid(mv+1)
    return mv

def search(physical,a,j,ends):
    p,gamma,_=map(float,physical)
    z=float(a)
    jj=float(j)
    # Search only produces proposed multipliers. The certificate above
    # decides every millivolt using the rounded integers, including ties.
    def constraints(x):
        c,d,l,t,Lp=x
        load=Lp*p
        u=sqrt(192*2*l**3/9*(l*l/144+c*l/16+c*c/7))
        e=96+2*p+gamma*z*z*(8*t-4*t*t)
        f=1-4*c*jj+4*c*c+2*d*(u-2*l/3)+2*l*d*d/5
        return [1-load*d*u/96,(.5*p+2*gamma*z*z*t-load*c*c)/p,(e-load*f)/p]
    initial=[.285,.9 if ends else 0,.14,1.22 if gamma else 1,2]
    bounds=[(.02,.6),(0,1.5) if ends else (0,0),(.01,.45) if ends else (.14,.14),
            (1,2) if gamma else (1,1),(.01,20)]
    fit=minimize(lambda x:-x[4],initial,method='SLSQP',bounds=bounds,
                 constraints=[dict(type='ineq',fun=constraints)],options={'ftol':1e-11,'maxiter':120})
    c,d,l,t,_=fit.x
    settings=[round(float(v)*MICRO) for v in (c,d,l,4*t)]
    return [*settings,certify(physical,a,j,settings)]

def solve(write):
    rows=[]
    archived=None if write else json.loads(TARGET.read_bytes())
    entries=json.loads(MATERIAL.read_bytes(),parse_float=F)['models']
    sources={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in [DEVICE,MATERIAL,Path(__file__).resolve()]}
    if archived:assert archived['sources']==sources
    series=[(F(i,100),integral(F(i,100))) for i in range(1,80)]
    for entry in entries:
        model=entry['model']
        if model not in ('stretch','stress'):continue
        for length in range(220,301,10):
            physical=params(model,entry['full'],length)
            if archived:
                record=archived['families'][len(rows)]
                assert record['model']==model and record['lengthUm']==length
                assert len(record['points'])==79
                for (a,j),pair in zip(series,record['points'],strict=True):
                    assert len(pair)==2 and pair[0][1]==0
                    for v in pair:
                        assert len(v)==5 and all(type(i) is int for i in v)
                        assert certify(physical,a,j,v[:4])==v[4]
            else:
                points=[[search(physical,a,j,ends) for ends in (False,True)] for a,j in series]
                record=dict(model=model,lengthUm=length,points=points)
            rows.append(record)
            print(model,length,[max((r[k][4],i+1) for i,r in enumerate(record['points'])) for k in (0,1)],flush=True)
    assert len(rows)==18
    if write:
        TARGET.write_text(json.dumps(dict(schema=1,sources=sources,families=rows),separators=(',',':'))+'\n',
                          encoding='utf-8',newline='\n')
    else:
        assert len(archived['families'])==len(rows)
    print(18*79*2,'rational barrier checks')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    solve(parser.parse_args().write)
