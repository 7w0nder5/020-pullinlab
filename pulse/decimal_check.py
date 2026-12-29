"""Independent 60-digit check of mechanical brackets and RC voltage cutoffs."""
from decimal import Decimal as D, localcontext, ROUND_CEILING
from pathlib import Path
import json
import gzip
import sys

ROOT=Path(__file__).resolve().parents[1]
HERE=ROOT/'pulse'
SHUNTS=(0,25,100,200)
WIDTHS=(1,256,512,1024,2048,4096,8192,None)


def check(ref,model,length,pct,r):
    a=D(pct)/100
    h=D('530e-9')
    gap=D('1930e-9')
    L=D(length)/10**6
    young=D(ref['youngGpa'])*10**9
    p=12*D(ref['stressMpa'])*10**6*(L/h)**2/young
    g=6*(gap*a/h)**2 if model=='stretch' else D(0)
    x=D(r[0])/10**6
    P=p+g*x
    u=P.sqrt()
    e=(-u/2).exp()
    t=(1-e)/(1+e)
    d=D('.5')-2*t/u
    slope=2*(D('.5')-3*t/u+(1-t*t)/4)/d**2
    scale=10**12*a*a*young*(h*gap)**3/(6*D('8.8541878128e-12')*L**4)
    lower=scale*(P/d-g*x*x/4)
    trial=lower+scale*g*(slope-x)**2/4
    assert r[1]==int(scale*(96+2*p+4*g))
    assert r[2]<=lower<=trial<=r[3],(length,pct,r)
    return min(lower-r[2],r[3]-trial)


def timing(pct,shunt,width,energy):
    c0=1+D(shunt)/100
    ca=c0+D(pct)/(100-pct)
    q=ca if width is None else ca*(1-(-D(width)/1024/ca).exp())
    factor=q*q*(1/c0-1/ca) if q<=c0 else 2*q-c0-q*q/ca
    return int((D(energy)/(factor*10**6)).sqrt().to_integral_value(rounding=ROUND_CEILING))-1


def build():
    refs=json.loads((ROOT/'validation/refit.json').read_text('utf8'),parse_float=D)
    archive=json.loads(gzip.decompress((HERE/'mechanical.gz').read_bytes()))
    data=[]
    margin=D('Infinity')
    for family in archive:
        model=family['model']
        inputs=next(r for r in refs['studies'] if r['model']==model and r['order']==12)
        for pct,row in enumerate(family['rows'],1):
            for ref,r in zip([inputs['full'],*inputs['held']],row,strict=True):
                margin=min(margin,check(ref,model,family['lengthUm'],pct,r))
            energy=min(r[2] for r in row)
            data.extend(timing(pct,shunt,width,energy) for shunt in SHUNTS for width in WIDTHS)
    print('minimum distance to stored endpoints',margin,'voltage limits',len(data))
    return dict(shunts=SHUNTS,widths=WIDTHS,limits=data)


if __name__=='__main__':
    with localcontext() as ctx:
        ctx.prec=60
        data=json.dumps(build(),separators=(',',':')).encode()
    path=HERE/'voltage.gz'
    if sys.argv[1:]==['--write']:
        path.write_bytes(gzip.compress(data,mtime=0))
    elif len(sys.argv)==1:
        assert data==gzip.decompress(path.read_bytes())
    else:
        raise SystemExit('Use --write or no arguments')
