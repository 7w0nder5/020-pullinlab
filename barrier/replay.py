"""Verify a lab barrier record with standard-library fractions and the local data."""
from argparse import ArgumentParser
from fractions import Fraction as F
from pathlib import Path
from math import isqrt
import json

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent

def require(condition):
    if not condition:
        raise ValueError('Barrier record mismatch')

def unique(pairs):
    obj=dict(pairs)
    require(len(obj)==len(pairs))
    return obj

def replay(record):
    require(set(record)=={'format','settings','youngGpa','stressMpa','weights','limitMv','exact','checks','proved'})
    require(record['format']=='PullInLab-barrier/1')
    s=record['settings']
    require(set(s)=={'model','lengthUm','pct','mv','ends'})
    require(type(s['ends']) is bool and s['model'] in ['stress','stretch'])
    require(all(type(s[k]) is int for k in ['pct','lengthUm','mv']))
    require(s['lengthUm'] in range(220,301,10) and 1<=s['pct']<=79 and 0<=s['mv']<=12000)
    archive=json.loads((HERE/'bounds.json').read_bytes())
    family=next(r for r in archive['families'] if (r['model'],r['lengthUm'])==(s['model'],s['lengthUm']))
    values=family['points'][s['pct']-1][int(s['ends'])]
    require(type(record['limitMv']) is int and all(type(x) is int for x in record['weights']))
    require(values==record['weights']+[record['limitMv']])
    analysis=json.loads((ROOT/'validation/beam-reference.json').read_bytes(),parse_float=str)
    fit=next(r['full'] for r in analysis['models'] if r['model']==s['model'])
    require(all(fit[k]==record[k] for k in ['youngGpa','stressMpa']))
    geometry=json.loads((ROOT/'data/processed/beam-2012.json').read_bytes())['measurement']
    a=F(s['pct'],100)
    length=F(s['lengthUm'],10**6)
    gap=F(geometry['gapNm'],10**9)
    h=F(geometry['thicknessNm'],10**9)
    e=F(fit['youngGpa'])*10**9
    sigma=F(fit['stressMpa'])*10**6
    p=12*sigma*length**2/(e*h**2)
    gamma=6*(gap/h)**2 if s['model']=='stretch' else 0
    unit=6*F('8.8541878128e-12')*length**4/(10**6*e*h**3*gap**3*a*(1-a))
    c,d,l,t=(F(x,10**6) for x in record['weights'])
    require(c>=0 and d>=0 and 0<l<=F(1,2) and t>=4)
    scale=10**12
    j=F(sum(2*a**i*scale//((2*i+1)*(2*i+3)) for i in range(48)),scale)
    C=2*(l**5/1296+c*l**4/144+c*c*l**3/63)
    z=C*192*scale**2
    root=isqrt(z.numerator//z.denominator)
    upper=F(root+int(root*root<z),scale)
    offset=96+2*p+gamma*a*a*(2*t-t*t/4)
    factor=1-4*c*j+4*c*c+2*d*(upper-2*l/3)+2*l*d*d/5
    require(offset>0 and factor>0)
    factor_s=(p+gamma*a*a*t)/2
    def margins(v):
        L=unit*v*v
        return [96-L*d*upper,factor_s-L*c*c,offset-L*factor]
    def checks(v):
        b,q,r=margins(v)
        return [b>=0,q>=0,r>0]
    require(all(checks(values[-1])) and not all(checks(values[-1]+1)))
    expected=dict(c=c,d=d,l=l,s0=t,j=j,C=C,upper=upper,e=offset,factor=factor,
                  curvature=d*upper,slope=factor_s,loadUnit=unit,L=unit*s['mv']**2)
    def fraction(x):return str(x.numerator)+'/'+str(x.denominator)
    exact={key:fraction(x) for key,x in expected.items()}
    exact['margins']=list(map(fraction,margins(s['mv'])))
    require(exact==record['exact'])
    require(all(type(x) is bool for x in record['checks']) and checks(s['mv'])==record['checks'])
    require(record['proved'] is all(record['checks']))
    return record['proved']

if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('record',type=Path)
    source=parser.parse_args().record
    if source.stat().st_size>16384:raise SystemExit('Oversized record')
    try:
        verdict=replay(json.loads(source.read_bytes(),object_pairs_hook=unique))
    except (ValueError,KeyError,TypeError,StopIteration,RecursionError) as exc:
        raise SystemExit('Invalid barrier record') from exc
    print('Verified record. Selected barrier excluded.' if verdict else 'Verified record. Selected barrier inconclusive.')
