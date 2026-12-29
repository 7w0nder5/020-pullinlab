"""Static fold by direct collocation of the beam and its zero-stiffness mode."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import scipy
from scipy.integrate import solve_bvp

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data/processed/beam-2012.json'
SOURCE = ROOT / 'validation/beam-reference.json'
REPORT = ROOT / 'validation/flex-reference.json'
EPS = 8.8541878128e-12
INPUT = json.loads(DATA.read_bytes())
G,T = (INPUT['measurement'][key]*1e-9 for key in ('gapNm','thicknessNm'))
POINTS = np.linspace(0,.5,33)


def solve(group,model,i,tol):
    length = group['lengthUm']*1e-6
    fit = model['full']
    e = fit['youngGpa']*1e9
    stress = fit['stressMpa']*1e6
    p0 = 12*stress*length**2/(e*T**2)
    gamma = 6*(G/T)**2 if model['model']=='stretch' else 0.
    scale = 6*EPS*length**4/(e*T**3*G**3)

    # q is deflection / initial gap. r is the neutral perturbation,
    # normalized to unit midpoint displacement. Only integrate the left half.
    def ode(x,y,params):
        load,p,dp = params
        gap = 1-y[0]
        q4 = p*y[2]+load/gap**2
        r4 = p*y[6]+dp*y[2]+2*load*y[4]/gap**3
        return np.vstack([y[1:4],q4,y[5:8],r4,y[1]**2,y[1]*y[5]])

    def boundary(a,b,params):
        _,p,dp=params
        return np.array([a[0],a[1],a[4],a[5],a[8],a[9],b[1],b[3],b[5],b[7],
                         b[4]-1,p-p0-2*gamma*b[8],dp-4*gamma*b[9]])

    x = np.linspace(0,.5,51)
    shape = np.array([16*x**2*(1-x)**2,32*x*(1-3*x+2*x*x),
                      32*(1-6*x+6*x*x),192*(2*x-1)])
    integral = 1024*(x**3/3-1.5*x**4+2.6*x**5-2*x**6+4*x**7/7)
    u = fit['fold'][i]
    y = np.vstack([u*shape,shape,u**2*integral,u*integral])
    params = [scale*fit['prediction'][i]**2,p0+2*gamma*y[8,-1],4*gamma*y[9,-1]]
    solution = solve_bvp(ode,boundary,x,y,p=params,tol=tol,max_nodes=12000)
    if not solution.success:
        raise ArithmeticError((group['lengthUm'],model['model'],solution.message))
    values = solution.sol(POINTS)
    err = np.max(np.abs(boundary(values[:,0],values[:,-1],solution.p)))
    if err>1e-8 or not 0<values[0,-1]<1 or solution.p[0]<=0:
        raise ArithmeticError('Nonphysical fold or inconsistent boundary conditions')
    return dict(voltage=float(np.sqrt(solution.p[0]/scale)),u=float(values[0,-1]),
                axial=float(solution.p[1]),profile=values[0].tolist(),neutral=values[4].tolist(),
                cells=len(solution.x)-1,boundary=float(err),residual=float(max(solution.rms_residuals)))


def calculate():
    rows=[]
    for model in json.loads(SOURCE.read_bytes())['models']:
        if model['model'] not in ('stress','stretch'):
            continue
        for i,group in enumerate(INPUT['groups']):
            coarse=solve(group,model,i,2e-6)
            fine=solve(group,model,i,2e-8)
            delta=abs(coarse['voltage']-fine['voltage'])
            if delta>1e-6:
                raise ArithmeticError('Voltage changed by more than a microvolt on refinement')
            rows.append(dict(model=model['model'],lengthUm=group['lengthUm'],coarseCells=coarse['cells'],
                             deltaV=delta,**fine))
    sources=[DATA,SOURCE,Path(__file__).resolve()]
    return dict(sourcesSha256={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in sources},
                halfDomain=POINTS.tolist(),rows=rows)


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
        for key in ['sourcesSha256','halfDomain']:
            assert result[key]==archive[key]
        for actual,expected in zip(result['rows'],archive['rows'],strict=True):
            assert actual['model']==expected['model'] and actual['lengthUm']==expected['lengthUm']
            for key in ['voltage','u','axial','profile','neutral']:
                np.testing.assert_allclose(actual[key],expected[key],atol=2e-9,rtol=1e-9)
    print('folds',len(result['rows']),'max voltage refinement',max(r['deltaV'] for r in result['rows']))
    print('maximum cells',max(r['cells'] for r in result['rows']))

