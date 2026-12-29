"""Certificates at matched fit pairs and independent lower corners."""
from pathlib import Path
from fractions import Fraction as F
from hashlib import sha256
from argparse import ArgumentParser
import sys
import numpy as np
import gzip
import json

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(ROOT))
from barrier.certify import params,integral,certify,DEVICE
SOURCE=ROOT/'validation/refit.json'
TARGET=HERE/'fits.gz'

def models():
    ref=json.loads(SOURCE.read_bytes(),parse_float=F)
    for study in ref['studies']:
        if study['order']!=12:continue
        assert [r['lengthUm'] for r in study['held']]==list(range(220,301,10))
        fits=[study['full'],*study['held']]
        corner={k:min(r[k] for r in fits) for k in ['youngGpa','stressMpa']}
        yield study['model'],[*fits,corner]

def sources():
    return {p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest()
            for p in [DEVICE,SOURCE,ROOT/'barrier/certify.py',Path(__file__).resolve()]}

def multipliers(parameters,points):
    """Batch search with eliminated endpoint weight and stretch tangent."""
    # The floating search does not decide a single reported voltage.
    # At fixed c, maximize (m-U)/sqrt(n) when positive using its derivative.
    grid=np.linspace(0,.55,65537)
    left=np.full_like(grid,.01)
    right=np.full_like(grid,.45)
    for _ in range(38):
        width=(left+right)/2
        P=width**2/144+grid*width/16+grid**2/7
        dP=width/72+grid/16
        increase=P>384*width*(P+width*dP/2)**2
        left=np.where(increase,width,left)
        right=np.where(increase,right,width)
    widths=(left+right)/2

    a,j=np.array(points,dtype=float).T
    p,g,_=np.array(parameters,dtype=float).T
    p,g=p[:,None],g[:,None]
    ga=g*a*a
    def evaluate(c,L):
        width=np.interp(c,grid,widths)
        P=width**2/144+c*width/16+c*c/7
        u=np.sqrt(384*width**3*P/9)
        du=u*(width/16+2*c/7)/(2*P)
        active=L*u*np.maximum(0,(2*width/3-u)/(2*width/5))>96
        if np.any(active):
            # The maximum permitted d is 96/(L*U). Solve for an endpoint
            # width on this branch using the logarithmic derivative of U.
            x=width[active]
            q=c[active]
            load=L[active]
            for _ in range(6):
                poly=x**2/144+q*x/16+q*q/7
                elasticity=1.5+x*(x/72+q/16)/(2*poly)
                target=10*(elasticity-1)/(3*(2*elasticity-1))
                ratio=96/(load*np.sqrt(384*x**3*poly/9)*target)
                x=x*ratio**(1/elasticity)
            width[active]=np.clip(x,.01,.45)
            P=width**2/144+c*width/16+c*c/7
            u=np.sqrt(384*width**3*P/9)
            du=u*(width/16+2*c/7)/(2*P)
        m,n=2*width/3,2*width/5
        d=np.minimum(np.maximum(0,(m-u)/n),96/(L*u))
        t=np.maximum(4,(2*L*c*c-p)/np.where(ga>0,ga,1))
        grad=2*j-c*t-d*du-np.where(active,d*du/u*(m-u-n*d),0)
        return width,d,t,u,grad
    # At fixed L, choose the smallest admissible S0 (called t). The
    # derivative of the last margin is 2L(2j-c*S0-d*dU/dc).
    def best(L):
        lo=np.zeros_like(L)
        hi=np.where(ga>0,.55,np.minimum(.55,np.sqrt(p/(2*L))))
        for _ in range(30):
            c=(lo+hi)/2
            increase=evaluate(c,L)[-1]>0
            lo=np.where(increase,c,lo)
            hi=np.where(increase,hi,c)
        c=(lo+hi)/2
        width,d,t,u,_=evaluate(c,L)
        e=96+2*p+ga*(2*t-t*t/4)
        f=1-4*c*j+4*c*c+2*d*(u-2*width/3)+2*width*d*d/5
        return e-L*f,c,d,width,t,u
    lo=np.zeros_like(ga)
    hi=np.full_like(ga,20)*p
    if np.any(best(hi)[0]>0):raise ArithmeticError('Search ceiling')
    for _ in range(34):
        L=(lo+hi)/2
        fits=best(L)[0]>0
        lo=np.where(fits,L,lo)
        hi=np.where(fits,hi,L)
    _,c,d,width,t,u=best(lo)
    if np.any(lo*d*u>96.000001):raise ArithmeticError('Bending constraint failed')
    return np.rint(np.stack([c,d,width,t],axis=-1)*10**6).astype(np.int64).tolist()

def run(write):
    archive=None if write else json.loads(gzip.decompress(TARGET.read_bytes()))
    if archive:assert archive['schema']==1 and archive['sources']==sources()
    rows=[]
    points=[(a,integral(a)) for a in [F(i,100) for i in range(1,80)]]
    count=0
    groups=list(models())
    pool=[params(m,f,l) for m,fs in groups for l in range(220,301,10) for f in fs]
    choices=iter(multipliers(pool,points)) if write else None
    for model,fits in groups:
        for length in range(220,301,10):
            saved=None if write else archive['families'][len(rows)]
            if saved:
                assert (saved['model'],saved['lengthUm'])==(model,length)
                assert len(saved['values'])==len(fits)
            values=[]
            for index,fit in enumerate(fits):
                physical=params(model,fit,length)
                if saved:
                    series=saved['values'][index]
                    for (a,j),item in zip(points,series,strict=True):
                        assert len(item)==5 and all(type(n) is int for n in item)
                        assert certify(physical,a,j,item[:4])==item[4]
                else:
                    series=[[*v,certify(physical,a,j,v)] for (a,j),v in zip(points,next(choices),strict=True)]
                values.append(series)
                count+=len(series)
            rows.append(dict(model=model,lengthUm=length,values=values))
            bounds=[[r[4] for r in series] for series in values]
            paired=[min(r) for r in zip(*bounds[:10])]
            print(model,length,max(bounds[0]),max(paired),max(bounds[10]),min(map(max,bounds[:10])),flush=True)
    assert len(rows)==18 and count==15642
    if write:
        doc=dict(schema=1,sources=sources(),families=rows)
        TARGET.write_bytes(gzip.compress(json.dumps(doc,separators=(',',':')).encode(),mtime=0))
    else:
        assert len(archive['families'])==len(rows)
    print(count,'exact material checks')

if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    run(parser.parse_args().write)
