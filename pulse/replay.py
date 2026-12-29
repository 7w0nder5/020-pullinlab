"""Verify a saved section 41 record against local material refits."""
from fractions import Fraction as F
from pathlib import Path
import json
import sys
from mechanical import ROOT, physical, bracket, factor, cutoff


def unique(pairs):
    result={}
    for k,v in pairs:
        if k in result:
            raise ValueError('duplicate JSON key')
        result[k]=v
    return result


def require(ok):
    if not ok:
        raise ValueError('inconsistent pulse record')


def verify(data):
    require(type(data) is dict and data.get('format')=='PullInLab-pulse/1')
    s=data['settings']
    require(type(s) is dict and set(s)=={'model','lengthUm','pct','mv','shuntPct','width'})
    model=s['model']
    require(model in ('stress','stretch'))
    for k,v in s.items():
        if k!='model':
            require(type(v) is int)
    length,pct,shunt,width,mv=(s[k] for k in ('lengthUm','pct','shuntPct','width','mv'))
    require(220<=length<=300 and length%10==0 and 1<=pct<=79 and 0<=mv<=24000)
    require(0<=width<=8192 and 0<=shunt<=200)
    refs=json.loads((ROOT/'validation/refit.json').read_text('utf8'),parse_float=F)
    study=next(x for x in refs['studies'] if x['order']==12 and x['model']==model)
    row=[bracket(physical(model,length,r),pct) for r in [study['full'],*study['held']]]
    energy=min(r[2] for r in row)
    limiting=[i for i,r in enumerate(row) if r[2]==energy]
    def passes(w):
        return mv*mv*10**6*factor(pct,shunt,w)<energy
    if passes(None):
        last=None
    else:
        lo,hi=0,8193
        while hi-lo>1:
            mid=(lo+hi)//2
            if passes(mid):
                lo=mid
            else:
                hi=mid
        last=lo
    f=factor(pct,shunt,width)
    expected=dict(format='PullInLab-pulse/1',settings=s,brackets=row,
                  factor=[str(f.numerator),str(f.denominator)],
                  limit=cutoff(row,2,shunt,width,pct),proved=passes(width),limiting=limiting,last=last)
    require(json.dumps(data,sort_keys=True)==json.dumps(expected,sort_keys=True))
    return expected['proved']


if __name__=='__main__':
    try:
        if len(sys.argv)!=2:
            raise ValueError('supply a pulse JSON file')
        record=json.loads(Path(sys.argv[1]).read_text('utf-8-sig'),object_pairs_hook=unique)
        print('Verified pulse record.', 'Displacement excluded.' if verify(record) else 'Inconclusive.')
    except (ValueError,TypeError,KeyError,OSError) as exc:
        raise SystemExit('Rejected: '+str(exc))
