"""Independent collocation-based refit and grouped predictions for the two beam models."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import scipy
from numpy.polynomial import Chebyshev
from scipy.optimize import least_squares

import flex
import beam

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT/'validation/refit-reference.json'
GROUPS = flex.INPUT['groups']
LENGTH = np.array([g['lengthUm']*1e-6 for g in GROUPS])
MEAN = np.array([np.mean(g['centivolts'])/100 for g in GROUPS])
# Interpolate log voltage versus log(1 + p0/40) at the reference length.
# p0 = 12 stress L² / (E h²). No modal approximation enters the final fit.
REF = 260e-6
LIMIT = np.log1p(1024/40)


def collocate(model,e,sigma,i):
    v,u=beam.physical(e,sigma,model=='stretch')
    fit=dict(youngGpa=e,stressMpa=sigma,prediction=v.tolist(),fold=u)
    return flex.solve(GROUPS[i],dict(model=model,full=fit),i,5e-8)


def interpolate(model,n=32):
    x=(1+np.cos(np.arange(n+1)*np.pi/n))*LIMIT/2
    y=[]
    for xi in x:
        sigma=40*np.expm1(xi)*100e3*flex.T**2/(12*REF**2)
        row=collocate(model,100.,float(sigma),4)
        y.append(np.log(row['voltage']))
    series=Chebyshev.fit(x,y,n,domain=(0,LIMIT))
    return series


def calibrate(model,series,omit):
    mask=np.arange(len(GROUPS))!=omit

    def voltage(logs):
        e,sigma=np.exp(logs)
        x=np.log1p(12*sigma*LENGTH**2/(e*1e3*flex.T**2*40))
        return np.exp(series(x))*np.sqrt(e/100)*(REF/LENGTH)**2

    def cost(logs):
        return (voltage(logs)-MEAN)[mask]

    fit=least_squares(cost,np.log([80.,3.]),jac='3-point',xtol=1e-13,ftol=1e-13,gtol=1e-13)
    if not fit.success:
        raise RuntimeError(fit.message)
    e,sigma=map(float,np.exp(fit.x))
    prediction=voltage(fit.x)
    indices=range(len(GROUPS)) if omit<0 else [omit]
    direct=[collocate(model,e,sigma,i) for i in indices]
    delta=max(abs(row['voltage']-prediction[j]) for j,row in zip(indices,direct))
    if delta>1e-7:
        raise ArithmeticError(('collocation check',model,omit,delta))
    return dict(omit=omit,youngGpa=e,stressMpa=sigma,condition=float(np.linalg.cond(fit.jac)),
                prediction=[r['voltage'] for r in direct],midpoint=[r['u'] for r in direct],delta=float(delta))


def calculate():
    rows=[]
    for model in ('stress','stretch'):
        series=interpolate(model)
        result=[calibrate(model,series,i) for i in range(-1,9)]
        residual=np.array([r['prediction'][0] for r in result[1:]])-MEAN
        rows.append(dict(model=model,fits=result,rmse=float(np.sqrt(np.mean(residual**2)))))
    sources=[flex.DATA,Path(beam.__file__).resolve(),Path(flex.__file__).resolve(),Path(__file__).resolve()]
    return dict(sourcesSha256={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in sources},
                rows=rows)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    result=calculate()
    if args.write:
        REPORT.write_text(json.dumps(dict(numpy=np.__version__,scipy=scipy.__version__,**result),
                          indent=2,allow_nan=False)+'\n',encoding='utf-8',newline='\n')
    else:
        archive=json.loads(REPORT.read_bytes())
        for key in ['numpy','scipy']:
            archive.pop(key)
        beam.verify(result,archive)
    for row in result['rows']:
        print(row['model'],row['rmse'],row['fits'][0]['youngGpa'],row['fits'][0]['stressMpa'],
              'max interpolation error',max(f['delta'] for f in row['fits']))

