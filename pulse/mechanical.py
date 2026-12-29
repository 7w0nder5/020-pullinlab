"""Rational mechanical bounds and directed RC timing bounds for section 41."""
from argparse import ArgumentParser
from fractions import Fraction as F
from pathlib import Path
from math import isqrt, sqrt, tanh
import gzip
import json

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
SCALE=1<<112
PARTS=1<<56
MICRO=1000000
QUANT=10**21
EPS=F('8.8541878128e-12')
H=F(530,10**9)
G=F(1930,10**9)


def exp_lower(x):
    x=F(x)
    if x<=-PARTS:
        raise ValueError('Exponential outside directed domain')
    z=int((1+x/PARTS)*SCALE)
    for _ in range(56):
        z=z*z//SCALE
    return F(z,SCALE)


def half_energy(p,upper=False):
    # H(P)=P/(1/2-2*tanh(sqrt(P)/4)/sqrt(P)).
    # tanh(a/4)/a decreases for a>0.
    p=F(p)
    if p<=0:
        raise ValueError('Positive effective tension required')
    root=isqrt(p.numerator*QUANT**2//p.denominator)
    a=F(root+int(not upper),QUANT)
    if upper:
        z=exp_lower(-a/2)
        ratio=(1-z)/(1+z)
    else:
        z=exp_lower(a/2)
        ratio=(z-1)/(z+1)
    denominator=F(1,2)-2*ratio/a
    assert denominator>0
    return p/denominator


def tangent(p,g):
    # Select a tangent with floats. The certificate verifies any supplied
    # integer slope. Values of transcendental functions here are untrusted.
    if not g:
        return 4000000
    low,high=4.,4.8
    for _ in range(40):
        s=(low+high)/2
        a=sqrt(float(p)+float(g)*s)
        t=tanh(a/4)
        d=.5-2*t/a
        integral=2*(.5-3*t/a+.25*(1-t*t))/(d*d)
        if s<integral:
            low=s
        else:
            high=s
    return round(MICRO*(low+high)/2)


def physical(model,length,ref):
    young=ref['youngGpa']*10**9
    stress=ref['stressMpa']*10**6
    span=F(length,10**6)
    p=12*stress*span**2/(young*H**2)
    gamma=6*(G/H)**2 if model=='stretch' else F(0)
    k=6*EPS*span**4/(young*H**3*G**3*10**6)
    return p,gamma,k


def bracket(material,pct,slope=None):
    p,gamma,k=material
    A=F(pct,100)
    g=gamma*A*A
    if slope is None:
        slope=tangent(p,g)
    assert 4000000<=slope<=4800000
    x=F(slope,MICRO)
    P=p+g*x
    if P<=F(1,10000):
        raise ValueError('Positive tension required for the secant interval')
    lo,hi=half_energy(P),half_energy(P,True)
    assert lo<=hi
    # The minimum of affine functions is concave. At the minimizing
    # quadratic profile, twice its supergradient is the integrated slope.
    h=F(1,10000)
    left=2*(half_energy(P+h)-hi)/h
    right=2*(hi-half_energy(P-h))/h
    assert left<=right
    error=max(abs(left-x),abs(right-x))
    multiplier=MICRO*A*A/k
    base=multiplier*(96+2*p+4*g)
    lower=multiplier*(lo-g*x*x/4)
    upper=multiplier*(hi+g*(error*error-x*x)/4)
    assert base<=lower<=upper
    return [slope,int(base),int(lower),-(-upper//1)]


def archive(stored=None):
    refit=json.loads((ROOT/'validation/refit.json').read_text('utf8'),parse_float=F)
    records=[]
    for model in ('stress','stretch'):
        study=next(r for r in refit['studies'] if r['model']==model and r['order']==12)
        refs=[study['full'],*study['held']]
        assert [r['lengthUm'] for r in refs[1:]]==list(range(220,301,10))
        for length in range(220,301,10):
            materials=[physical(model,length,r) for r in refs]
            rows=[]
            for pct in range(1,80):
                row=[bracket(mat,pct,stored[len(records)]['rows'][pct-1][i][0] if stored else None)
                     for i,mat in enumerate(materials)]
                rows.append(row)
            records.append(dict(model=model,lengthUm=length,rows=rows))
    return records


def factor(pct,shunt,width):
    c0=1+F(shunt,100)
    ca=F(100,100-pct)+F(shunt,100)
    if width is None:
        return ca-c0
    z=ca*(1-exp_lower(-F(width,1024)/ca))
    return (z*z/c0 if z<=c0 else 2*z-c0)-z*z/ca


def cutoff(row,k,shunt,width,pct):
    divisor=MICRO*factor(pct,shunt,width)
    if not divisor:
        return None
    a=min(r[k] for r in row)/divisor
    return isqrt((a.numerator-1)//a.denominator)


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    path=HERE/'mechanical.gz'
    assert exp_lower(-1)==exp_lower(F(-1))<F(368,1000)
    if args.write:
        records=archive()
        path.write_bytes(gzip.compress(json.dumps(records,separators=(',',':')).encode(),mtime=0))
    else:
        stored=json.loads(gzip.decompress(path.read_bytes()))
        records=archive(stored)
        assert records==stored
    flat=[r for family in records for row in family['rows'] for r in row]
    print('brackets',len(flat),'max width',max(r[3]-r[2] for r in flat),'max integer',max(r[3] for r in flat))
    for idx in (2,11,17):
        family=records[idx]
        for pct in (30,50,67,79):
            row=family['rows'][pct-1]
            print(family['model'],family['lengthUm'],pct,'limiter',min(range(10),key=lambda i:row[i][2]),
                  [(w,cutoff(row,1,25,w,pct),cutoff(row,2,25,w,pct)) for w in (256,512,1024,2048,None)])

if __name__=='__main__':
    main()
