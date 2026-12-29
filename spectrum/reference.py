"""Clamped beam modes from a static BVP and four eigenfunction BVPs."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import gzip
import json
import sys
import numpy as np
from scipy.integrate import solve_bvp
from scipy.linalg import eigh
from numpy.polynomial.legendre import leggauss

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(ROOT))
from validation.flex import DATA,SOURCE,REPORT,EPS,G,T

LEVELS=[*range(0,100000,5000),99000,99900,99990,99999,100000]
GRID=np.linspace(0,.5,33)
TARGET=HERE/'reference.gz'

def material(model,length):
    fit=model['full']
    l=length*1e-6
    e=fit['youngGpa']*1e9
    s=fit['stressMpa']*1e6
    return 12*s*l*l/(e*T*T),6*(G/T)**2 if model['model']=='stretch' else 0,6*EPS*l**4/(e*T**3*G**3)

def equilibrium(p0,gamma,u):
    # Displacement control avoids loss of rank at a voltage fold.
    def rhs(x,y,params):
        p,k=params
        return np.vstack((y[1:4],p*y[2]+k/(1-y[0])**2,y[1]**2))
    def bc(a,b,params):
        return np.array([a[0],a[1],a[4],b[0]-u,b[1],b[3],params[0]-p0-2*gamma*b[4]])
    x=np.linspace(0,.5,65)
    y=u*np.vstack((16*x**2*(1-x)**2,32*x*(1-3*x+2*x*x),32*(1-6*x+6*x*x),
        192*(2*x-1),u*1024*(x**3/3-1.5*x**4+2.6*x**5-2*x**6+4*x**7/7)))
    sol=solve_bvp(rhs,bc,x,y,p=[p0+2*gamma*y[4,-1],u*384],tol=2e-9,max_nodes=12000)
    if not sol.success:
        raise ArithmeticError(sol.message)
    return sol

# Cubic Hermite element eigenvectors provide independent node-count
# seeds. The collocation solve below supplies the reported eigenvalues.
def seeds(eq,gamma,odd):
    n=24
    h=.5/n
    size=2*(n+1)
    nodes=np.linspace(0,.5,n+1)
    x,w=leggauss(8)
    t=(1+x)/2
    basis=np.array([1-3*t*t+2*t**3,t-2*t*t+t**3,3*t*t-2*t**3,t**3-t*t])
    d=np.array([-6*t+6*t*t,1-4*t+3*t*t,6*t-6*t*t,3*t*t-2*t])/h
    dd=np.array([-6+12*t,-4+6*t,6-12*t,6*t-2])/h**2
    p,k=eq.p
    stiff=np.zeros((size,size))
    mass=np.zeros_like(stiff)
    g=np.zeros(size)
    weights=w*h/2
    base=(dd*weights)@dd.T+p*(d*weights)@d.T
    for j in range(n):
        sl=slice(2*j,2*j+4)
        q=eq.sol(nodes[j]+h*t)
        mass[sl,sl]+=(basis*weights)@basis.T
        stiff[sl,sl]+=base-(basis*(2*k*weights/(1-q[0])**3))@basis.T
        g[sl]+=d@(q[1]*weights)
    if not odd:
        stiff+=4*gamma*np.outer(g,g)
    keep=np.delete(np.arange(size),[0,1,size-2 if odd else size-1])
    ix=np.ix_(keep,keep)
    vals,vec=eigh(stiff[ix],mass[ix],subset_by_index=(0,1))
    for j,value in enumerate(vals):
        v=np.zeros(size)
        v[keep]=vec[:,j]/np.sqrt(2)
        if v[2]<0:v*=-1
        yield value,nodes,v[::2],v[1::2]/h

def eigen(eq,gamma,odd,seed):
    from scipy.interpolate import CubicHermiteSpline
    value,nodes,r,slope=seed
    curve=CubicHermiteSpline(nodes,r,slope)
    x=np.linspace(0,.5,121)
    def rhs(x,y,params):
        q=eq.sol(x)
        lam,dp=params
        p,k=eq.p
        fourth=p*y[2]+dp*q[2]+(lam+2*k/(1-q[0])**3)*y[0]
        return np.vstack((y[1:4],fourth,q[1]*y[1],y[0]**2,y[0]/(1-q[0])**2))
    def bc(a,b,params):
        return np.array([a[0],a[1],a[4],a[5],a[6],b[0] if odd else b[1],
            b[2] if odd else b[3],b[5]-.5,params[1]-(0 if odd else 4*gamma*b[4])])
    y=np.vstack([curve(x,j) for j in range(4)]+[0*x,x,0*x])
    dp=0 if odd else 2*gamma*float(np.sum((eq.sol(x)[1]*y[1])[1:]+(eq.sol(x)[1]*y[1])[:-1]))*(x[1]-x[0])
    sol=solve_bvp(rhs,bc,x,y,p=[value,dp],tol=5e-8,max_nodes=12000)
    if not sol.success:
        raise ArithmeticError((sol.message,value,eq.p))
    profile=sol.sol(GRID)[0]
    if profile[1]<=0 or abs(value-sol.p[0])>max(.1,.001*abs(value)):
        raise ArithmeticError(('eigenvalue seed drift',value,sol.p[0]))
    return dict(eigen=float(sol.p[0]),seed=float(value),samples=profile.tolist(),gain=float(2*sol.y[6,-1]),
        residual=float(max(sol.rms_residuals)))

def family(model,ref,levels=LEVELS):
    length=ref['lengthUm']
    p0,gamma,scale=material(model,length)
    records=[]
    for index in levels:
        u=ref['u']*index/100000
        eq=equilibrium(p0,gamma,u)
        modes=[]
        for odd in (False,True):
            modes.append([eigen(eq,gamma,odd,seed) for seed in seeds(eq,gamma,odd)])
        ordered=[modes[j%2][j//2] for j in range(4)]
        assert all(a['eigen']<b['eigen'] for a,b in zip(ordered,ordered[1:]))
        records.append(dict(level=index,u=u,volts=float(np.sqrt(eq.p[1]/scale)),modes=ordered,
            residual=float(max(eq.rms_residuals))))
    print(ref['model'],length,len(records),records[-1]['modes'][0]['eigen'],flush=True)
    return dict(lengthUm=length,model=ref['model'],records=records)

def solve_all():
    models={m['model']:m for m in json.loads(SOURCE.read_bytes())['models']}
    refs=json.loads(REPORT.read_bytes())['rows']
    files=[DATA,SOURCE,REPORT,ROOT/'validation/flex.py',Path(__file__).resolve()]
    return dict(schema=1,sources={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in files},
        families=[family(models[ref['model']],ref) for ref in refs])

if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    result=solve_all()
    if args.write:
        TARGET.write_bytes(gzip.compress(json.dumps(result,separators=(',',':')).encode(),mtime=0))
    else:
        saved=json.loads(gzip.decompress(TARGET.read_bytes()))
        assert saved['sources']==result['sources']
        for ref,new in zip(saved['families'],result['families'],strict=True):
            assert ref['lengthUm']==new['lengthUm'] and ref['model']==new['model']
            for a,b in zip(ref['records'],new['records'],strict=True):
                assert a['level']==b['level'] and abs(a['volts']-b['volts'])<1e-8
                for u,v in zip(a['modes'],b['modes'],strict=True):
                    assert abs(u['eigen']-v['eigen'])<1e-5
                    assert abs(u['gain']-v['gain'])<1e-7
                    np.testing.assert_allclose(u['samples'],v['samples'],atol=1e-7,rtol=0)
    print('validated',sum(len(r['records'])*4 for r in result['families']),'modes')
