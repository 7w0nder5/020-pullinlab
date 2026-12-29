"""Verify an exported time-quantization record with the Python standard library."""
from decimal import Decimal as D, localcontext
from pathlib import Path
import gzip
import json
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from packed.decimal_check import CASES


def unique(pairs):
    data=dict(pairs)
    if len(data)!=len(pairs):
        raise ValueError('Duplicate record key')
    return data


def valid(ok):
    if not ok:
        raise ValueError('Inconsistent duration record')


def verify(data):
    settings=data['settings']
    valid(set(settings)=={'profile','mv','group','rank'})
    p,mv,k,index=(settings[f] for f in ('profile','mv','group','rank'))
    valid(all(type(v) is int for v in (p,mv,index)))
    valid(0<=p<8 and 1<=mv<=24000 and 0<=index<8588361792)
    valid(k in ('recovered','floorExcess','outside','zero'))
    model,length,pct,shunt=CASES[p]
    archive=json.loads(gzip.decompress((ROOT/'pulse/mechanical.gz').read_bytes()))
    family=next(r for r in archive if r['model']==model and r['lengthUm']==length)
    energy=min(row[2] for row in family['rows'][pct-1])
    a,b,c,d=data['bracket']
    valid(all(type(v) is int for v in (a,b,c,d)))
    valid(1<=b<=16383 and 0<=a<=8*b)
    with localcontext() as ctx:
        ctx.prec=70
        c0=1+D(shunt)/100
        ca=c0+D(pct)/(100-pct)

        def passes(n,r):
            z=ca*(1-(-D(n)/r/ca).exp())
            cost=z*z*(1/c0-1/ca) if z<c0 else 2*z-c0-z*z/ca
            return mv**2*10**6*cost<energy

        valid(passes(a,b))
        if d:
            valid(1<=d<=16383 and 0<c<=8*d and c*b-a*d==1 and b+d>16383 and not passes(c,d))
        else:
            valid((a,b,c,d)==(8,1,0,0))
    cap=[0]*8255
    for n in range(1,8255):
        cap[n]=cap[n-1]+min(64,n,8255-n)
    w=(1024*a)//b
    counts=dict(width=w,direct=0,ceiling=0,recovered=0,floorExcess=0,outside=0,zero=0)
    rank=data['rank']
    request=None
    for r in range(1,16384):
        threshold=min(8254,(c*r-1)//d if d else r*8)
        valid(threshold==min(8254,a*r//b))
        up=min(8254,w*r//1024)
        down=min(8254,((w+1)*r-1)//1024)
        counts['direct']+=cap[threshold]
        counts['ceiling']+=cap[up]
        for name,first,last in [('recovered',up+1,threshold),('floorExcess',threshold+1,min(8*r,down)),
                                ('outside',8*r+1,down),('zero',1,(r-1)//1024)]:
            if first>last:
                continue
            size=cap[last]-cap[first-1]
            offset=counts[name]
            if name==k and rank is not None and offset<=rank<offset+size:
                for n in range(first,last+1):
                    for tail in range(max(0,n-8191),min(63,n-1)+1):
                        if offset==rank:
                            request=dict(profile=p,mv=mv,ticks=n-tail,tail=tail,rc=r,cancel=0,cursor=None)
                        offset+=1
            counts[name]+=size
    expected_rank=min(index,counts[k]-1) if counts[k] else None
    valid((request is None)==(expected_rank is None))
    expected=dict(format='PullInLab-duration/1',settings=settings,energy=energy,bracket=[a,b,c,d],
                  counts=counts,rank=expected_rank,request=request)
    valid(json.dumps(expected,sort_keys=True)==json.dumps(data,sort_keys=True))
    return counts[k]


if __name__=='__main__':
    if len(sys.argv)!=2:
        raise SystemExit('Use replay.py RECORD')
    try:
        raw=sys.stdin.read() if sys.argv[1]=='-' else Path(sys.argv[1]).read_text('utf8')
        print('Verified time tuples',verify(json.loads(raw,object_pairs_hook=unique)))
    except (ValueError,TypeError,KeyError,ArithmeticError,OSError) as error:
        raise SystemExit(str(error)) from None
