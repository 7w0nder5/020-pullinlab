"""Independent SI beam calibration with Gauss quadrature and SciPy fitting."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import scipy
from scipy.optimize import least_squares, brentq
from scipy.special import roots_legendre

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data/processed/beam-2012.json'
REPORT = ROOT / 'validation/beam-reference.json'
MODELS = ('bending','membrane','power','stress','stretch')
INPUT = json.loads(DATA.read_bytes())
L = np.array([g['lengthUm'] for g in INPUT['groups']])*1e-6
Y = np.array([g['centivolts'] for g in INPUT['groups']])/100
OBS = Y.mean(axis=1)
EPS = 8.8541878128e-12
B,G,H = (INPUT['measurement'][key]*1e-9 for key in ('widthNm','gapNm','thicknessNm'))
I = B*H**3/12
s,weights = roots_legendre(80)
s=(s+1)/2
weights=weights/2
phi=16*s*s*(1-s)**2
slope=32*s*(1-s)*(1-2*s)
curvature=32*(1-6*s+6*s*s)
J=weights@(slope**2)
K=weights@(curvature**2)


def physical(e_gpa,stress_mpa,stretch):
    e=e_gpa*1e9
    axial=stress_mpa*1e6*B*H
    k=e*I*K/L**3+axial*J/L
    cubic=e*B*H*J**2/(2*L**3) if stretch else np.zeros_like(k)
    fractions=[]
    voltage=[]
    for length,k1,k3 in zip(L,k,cubic):
        def force(u):
            x=G*u
            return k1*x+k3*x**3

        def load(u):
            return EPS*B*length/2*(weights@(phi/(G-G*u*phi)**2))

        def tangent(u):
            df=k1+3*k3*(G*u)**2
            dload=EPS*B*length*(weights@(phi**2/(G-G*u*phi)**3))
            return df*load(u)-force(u)*dload
        u=brentq(tangent,0,.9,xtol=1e-14)
        fractions.append(u)
        voltage.append(np.sqrt(force(u)/load(u)))
    return np.array(voltage),fractions


def solve(model,omit):
    take=np.arange(len(L))!=omit
    if model=='power':
        def predict(par):
            return par[0]*(260e-6/L)**par[1]
        start=[10,1.5]
    else:
        def material(par):
            if model=='bending':return par[0],0.
            if model=='membrane':return 0.,par[0]
            return tuple(par)
        def predict(par):
            return physical(*material(par),model=='stretch')[0]
        start={'bending':[120],'membrane':[3],'stress':[100,3],'stretch':[60,3]}[model]
    fit=least_squares(lambda par: (predict(par)-OBS)[take],start,bounds=(0,np.inf),x_scale='jac',
                      ftol=1e-13,xtol=1e-13,gtol=1e-13,jac='3-point')
    if not fit.success:raise ValueError(fit.message)
    if model=='power':
        young,stress,fold,exponent=None,None,[None]*9,fit.x[1]
    else:
        young,stress=material(fit.x)
        _,fold=physical(young,stress,model=='stretch')
        exponent=None
    pred=predict(fit.x)
    values=dict(youngGpa=young,stressMpa=stress,exponent=exponent)
    if omit<0:return dict(**values,prediction=pred.tolist(),fold=fold)
    return dict(**values,prediction=pred[omit],midGapFraction=fold[omit])


def repeats():
    # Independent least-squares projection for all 5^9 observation vectors.
    # Only construct one block of observations at a time.
    design=np.column_stack([physical(1,0,False)[0]**2,physical(0,1,False)[0]**2])
    n=5**9
    result=np.empty((2,n))
    for start in range(0,n,8192):
        end=min(start+8192,n)
        indices=np.arange(start,end)
        matrix=np.vstack([y[(indices//(5**j))%5] for j,y in enumerate(Y)])
        result[:,start:end]=np.linalg.lstsq(design,matrix**2,rcond=None)[0]
    e,sigma=result
    bins=np.r_[-np.inf,np.arange(0,201,5),np.inf]
    indices=np.searchsorted(bins,e,side='right')-1
    first=[None]*42
    ids,positions=np.unique(indices,return_index=True)
    for j,k in zip(ids,positions):first[int(j)]=int(k)
    return dict(count=n,first=first,minId=int(e.argmin()),maxId=int(e.argmax()),stressMinId=int(sigma.argmin()),
                stressMaxId=int(sigma.argmax()),invalidYoung=np.flatnonzero(e<0).tolist(),
                invalidStress=np.flatnonzero(sigma<0).tolist(),histogram=np.histogram(e,bins=bins)[0].tolist(),
                youngGpa=np.percentile(e,[0,5,25,50,75,95,100]).tolist(),
                stressMpa=np.percentile(sigma,[0,5,25,50,75,95,100]).tolist())


def calculate():
    models=[]
    for model in MODELS:
        full=solve(model,-1)
        held=[solve(model,i) for i in range(9)]
        errors=np.array([r['prediction'] for r in held])-OBS
        models.append(dict(model=model,full=full,held=held,rmse=float(np.sqrt(np.mean(errors**2))),
                           mae=float(np.mean(abs(errors)))))
    paths=[DATA,Path(__file__).resolve()]
    return dict(sourcesSha256={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in paths},
                mean=OBS.tolist(),sd=Y.std(axis=1).tolist(),models=models,spread=repeats())


def verify(actual,expected):
    if isinstance(expected,dict):
        if set(actual)!=set(expected):raise ValueError('Fields differ')
        for k,v in expected.items():verify(actual[k],v)
    elif isinstance(expected,list):
        if len(actual)!=len(expected):raise ValueError('Length mismatch')
        for x,y in zip(actual,expected):verify(x,y)
    elif isinstance(expected,float):
        np.testing.assert_allclose(actual,expected,rtol=1e-6,atol=2e-8)
    elif expected!=actual:raise ValueError((actual,expected))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    report=calculate()
    if args.write:
        REPORT.write_text(json.dumps(dict(numpy=np.__version__,scipy=scipy.__version__,**report),
                          indent=2,allow_nan=False)+'\n',encoding='utf-8',newline='\n')
    else:
        archived=json.loads(REPORT.read_bytes())
        for key in ('numpy','scipy'):archived.pop(key)
        verify(report,archived)
    print([(m['model'],m['rmse']) for m in report['models']])
    print(report['spread']['count'],'combinations, negative modulus IDs',report['spread']['invalidYoung'])

