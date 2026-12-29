"""Enumerate the nine-reading plans independently using bars and matrix determinants."""
from hashlib import sha256
from itertools import combinations
import gzip
import argparse
import json
from pathlib import Path

import numpy as np

import refit

ROOT = refit.ROOT
SOURCE = ROOT/'validation/refit-reference.json'
REPORT = ROOT/'validation/allocation-reference.json'
SCORES = ROOT/'validation/allocation-scores.gz'


def sensitivities():
    matrices=[]
    for model in json.loads(SOURCE.read_bytes())['rows']:
        series=refit.interpolate(model['model'])
        for row in model['fits']:
            def voltage(e,s):
                x=np.log1p(12*s*refit.LENGTH**2/(e*1e3*refit.flex.T**2*40))
                return np.exp(series(x))*np.sqrt(e/100)*(refit.REF/refit.LENGTH)**2
            e,s=row['youngGpa'],row['stressMpa']
            step=1.e-4
            columns=[]
            for i in range(2):
                def shifted(t):
                    return voltage(e*np.exp(t) if i==0 else e,s if i==0 else s*np.exp(t))
                derivative=(shifted(-2*step)-8*shifted(-step)+8*shifted(step)-shifted(2*step))/(12*step)
                columns.append(derivative)
            matrices.append(np.column_stack(columns))
    return np.array(matrices)


def solve(matrices,plans,noise):
    weights=np.ones(9) if noise=='equal' else np.array([np.std(g['centivolts'])/100 for g in refit.GROUPS])
    sizes=np.count_nonzero(plans,axis=1)
    columns=[]
    for j in matrices:
        scaled=j/weights[:,None]
        gram=scaled.T@(plans[:,:,None]*scaled)
        det=np.linalg.det(gram)
        det[sizes<2]=0
        if np.any(det[sizes>=2]<=0):
            raise ArithmeticError('Unexpected deficient matrix')
        columns.append(det)
    values=np.array(columns).T
    maxima=values.max(axis=0)
    scores=np.sqrt(values/maxima).min(axis=1)
    frontier=[]
    for minimum in range(2,10):
        feasible=np.where(sizes>=minimum)[0]
        best=max(scores[feasible])
        winners=feasible[scores[feasible]>=best-1e-12]
        frontier.append(dict(minimum=minimum,counts=plans[winners[0]].tolist(),ties=len(winners),
                             feasible=len(feasible),efficiency=float(best)))
    return dict(noise=noise,maxima=maxima.tolist(),frontier=frontier),scores


def calculate():
    plans=np.array([np.diff((0,*bars,18))-1 for bars in combinations(range(1,18),8)])
    assert plans.shape==(24310,9) and (plans.sum(axis=1)==9).all()
    matrices=sensitivities()
    sources=[refit.flex.DATA,SOURCE,Path(refit.__file__).resolve(),Path(__file__).resolve()]
    results,columns=zip(*(solve(matrices,plans,noise) for noise in ('equal','observed')))
    scores=np.array(columns,dtype='<f8')
    return dict(sourcesSha256={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in sources},
                scenarios=matrices.tolist(),plans=len(plans),results=list(results)),scores


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    result,scores=calculate()
    if args.write:
        raw=scores.tobytes()
        result['scoresSha256']=sha256(raw).hexdigest()
        SCORES.write_bytes(gzip.compress(raw,compresslevel=9,mtime=0))
        REPORT.write_text(json.dumps(result,indent=2,allow_nan=False)+'\n',encoding='utf-8',newline='\n')
    else:
        raw=gzip.decompress(SCORES.read_bytes())
        expected=json.loads(REPORT.read_bytes())
        assert sha256(raw).hexdigest()==expected.pop('scoresSha256')
        np.testing.assert_allclose(scores.ravel(),np.frombuffer(raw,dtype='<f8'),rtol=0,atol=1e-8)
        refit.beam.verify(result,expected)
    for r in result['results']:
        print(r['noise'],r['frontier'][3])

