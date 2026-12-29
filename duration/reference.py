"""Independent inverse in decimal arithmetic and direct integer RC scans."""
from decimal import Decimal as D, localcontext
from fractions import Fraction
from pathlib import Path
from hashlib import sha256
import subprocess
import json
import gzip
import sys

ROOT=Path(__file__).resolve().parents[1]
HERE=ROOT/'duration'
sys.path.insert(0,str(ROOT))
from packed.decimal_check import CASES

MAX=16383
OUTPUT=HERE/'reference.gz'


def neighbors(value):
    # Last convergent and the last semiconvergent within the register width.
    x=Fraction(value)
    n,d=x.numerator,x.denominator
    a,b,c,e=0,1,1,0
    while d:
        k,r=divmod(n,d)
        if b+k*e>MAX:
            break
        a,b,c,e=c,e,a+k*c,b+k*e
        n,d=d,r
    if d==0:
        raise ArithmeticError('Exact low-denominator boundary')
    k=(MAX-b)//e
    low=Fraction(a+k*c,b+k*e)
    high=Fraction(c,e)
    if high<low:
        low,high=high,low
    assert low<x<high
    return low.numerator,low.denominator,high.numerator,high.denominator


def inverse(energy,pct,shunt):
    c0=1+D(shunt)/100
    ca=c0+D(pct)/(100-pct)
    diff=ca-c0
    for mv in range(1,24001):
        target=D(energy)/(mv*mv*10**6)
        if target>=diff:
            yield (8,1,0,0)
            continue
        if target<=c0*diff/ca:
            residual=1-(target*c0/(ca*diff)).sqrt()
        else:
            residual=((diff-target)/ca).sqrt()
        time=-ca*residual.ln()
        yield (8,1,0,0) if time>8 else neighbors(time)


def build(exe):
    families=json.loads(gzip.decompress((ROOT/'pulse/mechanical.gz').read_bytes()))
    rows=[]
    for model,length,pct,shunt in CASES:
        f=next(v for v in families if v['model']==model and v['lengthUm']==length)
        energy=min(row[2] for row in f['rows'][pct-1])
        rows.extend(inverse(energy,pct,shunt))
    assert len(rows)==192000
    print('inverted',len(rows),'limits',flush=True)
    raw=''.join('%d %d %d %d\n'%r for r in rows)
    result=subprocess.run([exe],input=raw.encode('ascii'),capture_output=True,check=True)
    counts=[tuple(map(int,line.split())) for line in result.stdout.splitlines()]
    assert len(counts)==len(rows)
    fields=['direct','ceiling','floorExcess','outside']
    totals={k:sum(r[j] for r in counts) for j,k in enumerate(fields)}
    print(totals,flush=True)
    paths=['duration/reference.py','duration/count.cpp','packed/decimal_check.py','pulse/mechanical.gz']
    sources={s:sha256((ROOT/s).read_bytes()).hexdigest() for s in paths}
    return dict(schema=1,sources=sources,profiles=CASES,totals=totals,
                rows=[a+b for a,b in zip(rows,counts,strict=True)])


if __name__=='__main__':
    if len(sys.argv) not in (2,3) or len(sys.argv)==3 and sys.argv[2]!='--write':
        raise SystemExit('Use reference.py PATH_TO_COUNTER [--write]')
    with localcontext() as ctx:
        ctx.prec=55
        raw=json.dumps(build(Path(sys.argv[1]).resolve()),separators=(',',':')).encode()
    if len(sys.argv)==3:
        OUTPUT.write_bytes(gzip.compress(raw,compresslevel=6,mtime=0))
    else:
        assert raw==gzip.decompress(OUTPUT.read_bytes())
