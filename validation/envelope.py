"""Check integer charge enclosures and replay closed sets as dense bitmaps."""
from argparse import ArgumentParser
from decimal import Decimal, localcontext
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import gzip
import json
import numpy as np
import struct

ROOT=Path(__file__).resolve().parents[1]
TARGET=ROOT/'validation/envelope.json'
BASE=ROOT/'validation/burst-reference.gz'
S=2**25
UNIT=25
LIMIT=800000
# Half-unit spacing separates adjacent singleton endpoints by a blank bit.
FULL=(1 << (2*LIMIT//UNIT+1))-1


@lru_cache(maxsize=3)
def kernel(m):
    a=1000000-np.arange(0,LIMIT+1,UNIT,dtype=np.int64)
    b=4000000+a
    c0=S*b//(4*a)
    c1=-(-S*b//(4*a))
    k0=k1=0
    low=high=S
    for r in range(1,10):
        low=low*a//(m*b*r)
        high=-(-high*a//(m*b*r))
        if r%2:
            if r<=7:
                k0=k0+low
            k1=k1+high
        else:
            k0=k0-high
            k1=k1-low
    assert np.all((0<k0)&(k0<=k1)&(k1<S))
    with localcontext() as ctx:
        ctx.prec=45
        for j,(x,y) in enumerate(zip(a.tolist(),b.tolist())):
            c=Decimal(y)/(4*x)
            k=1-(-Decimal(x)/(y*m)).exp()
            assert int(c0[j])<=S*c<=int(c1[j])
            assert int(k0[j])<=S*k<=int(k1[j])
    return c0,c1,k0,k1


def codes(speed,cell,m,length):
    c0,c1,k0,k1=kernel(m)
    entries=LIMIT//cell
    # Add the zero-calibration path at the front of both edge arrays.
    knots=np.arange(entries+1,dtype=np.int64)*(cell//UNIT)
    left=np.r_[0,knots[:-1]]
    right=np.r_[0,knots[1:]]
    q0=np.zeros_like(left)
    q1=np.zeros_like(right)
    # Independent real-valued step envelopes with tighter exponential factors.
    z0=np.zeros_like(left,dtype=np.longdouble)
    z1=np.zeros_like(right,dtype=np.longdouble)
    for k in reversed(range(length*m)):
        shift=(k+1)*speed//(m*UNIT)
        lo=(left-shift).clip(min=0)
        hi=(right+shift).clip(max=LIMIT//UNIT)
        hi[0]=0
        q0+=np.minimum((c0[lo]-q0)*k0[lo],(c0[lo]-q0)*k1[lo])//S
        q1-=np.minimum((q1-c1[hi])*k0[hi],(q1-c1[hi])*k1[hi])//S
        for v,j in [(z0,lo),(z1,hi)]:
            c=1/(1-j.astype(np.longdouble)*UNIT/1000000)+.25
            v[:]+=(c-v)*(-np.expm1(-1/(4*c*m)))
        assert np.all(q0<=S*z0) and np.all(q1>=S*z1)
    def adc(q,cap,zero):
        n=5376*S*q.astype(object)
        d=(cap.astype(object)+4*S)*int(zero)
        return ((n+d//2)//d).clip(0,8191).astype('<u2')
    low=adc(q0[1:],c1[right[1:]],q1[0])
    high=adc(q1[1:],c0[left[1:]],q0[0])
    assert np.all(low<=high)
    return low,high


def expand(mask,steps):
    # Dilate by a closed symmetric radius in O(log(radius)) shifts.
    reach=0
    while reach<steps:
        n=min(steps-reach,2*reach+1)
        # Keep an offset origin during dilation. Clipping an intermediate
        # shift at either boundary can leave a hole on the opposite shift.
        if reach==0:
            mask <<= steps
        mask=mask | (mask<<n) | (mask>>n)
        reach+=n
    return (mask>>steps) & FULL


def spans(mask):
    packed=[]
    while mask:
        start=(mask&-mask).bit_length()-1
        suffix=mask>>start
        size=(suffix^(suffix+1)).bit_length()-1
        stop=start+size-1
        assert start%2==stop%2==0
        packed.extend((start//2*UNIT,stop//2*UNIT))
        mask^=((1<<size)-1)<<start
    return packed


def update_hash(hash_state,mask):
    endpoints=spans(mask)
    hash_state.update(struct.pack('<I',len(endpoints)//2))
    if endpoints:
        hash_state.update(struct.pack('<'+'I'*len(endpoints),*endpoints))
    return len(endpoints)//2

def replay(tables,speed,cell,records):
    @lru_cache(maxsize=4096)
    def support(pulse,observed):
        low,high=tables[pulse]
        fits=(low<=observed+1)&(high>=observed-1)
        edges=np.flatnonzero(np.diff(np.r_[False,fits,False]))
        mask=0
        for left,right in edges.reshape((-1,2)).tolist():
            start=left*cell*2//UNIT
            length=(right-left)*cell*2//UNIT+1
            mask |= ((1<<length)-1)<<start
        return mask
    digest=sha256()
    amounts=[0,0,0]
    components=[0,0,0]
    total=0
    for row in records:
        samples=row['samples'][:len(row['samples'])//2*2]
        ticks=[s[0] for s in samples]
        radii=[0]+[(b-a)*speed*2//UNIT for a,b in zip(ticks,ticks[1:])]
        for dx in [-1,0,1]:
            for dy in [-1,0,1]:
                masks=[support(s[1],s[2]+(dx if s[1]==1 else dy)) for s in samples]
                # The backward pass starts from the last measurement and
                # visits every half-frame, regardless of code order.
                backwards=[0]*len(samples)
                suffix=FULL
                for j in range(len(samples)-1,-1,-1):
                    suffix &= masks[j]
                    backwards[j]=suffix
                    suffix=expand(suffix,radii[j])
                prefix=FULL
                for j,mask in enumerate(masks):
                    prefix=expand(prefix,radii[j])&mask
                    if j%2:
                        local=expand(masks[j-1],radii[j])&mask
                        for i,g in enumerate((local,prefix,prefix&backwards[j])):
                            amounts[i]+=bool(g)
                            components[i]+=update_hash(digest,g)
                        total+=1
    return dict(total=total,nonempty=amounts,components=components,sha256=digest.hexdigest())


def audit():
    for radius in (0,1,2,4,24,400,38400):
        assert expand(1,radius)==(1<<(radius+1))-1
        assert expand(1<<64000,radius)==((1<<(radius+1))-1)<<(64000-radius)
        assert expand(0,radius)==0
    data=BASE.read_bytes()
    records=json.loads(gzip.decompress(data))['rows']
    table_hash=sha256()
    count=0
    results=[]
    for speed,cell,m in [(0,100,1),(300,100,2),(500,100,2),(16000,100,4),
                         (100,800,1),(400,400,4),(2000,200,1),(800,50,2),(500,25,4)]:
        tables={}
        for length in (1,29):
            limits=codes(speed,cell,m,length)
            for vector in limits:
                table_hash.update(vector.tobytes())
                count+=len(vector)
            tables[length]=limits
        stats=replay(tables,speed,cell,records) if cell==100 else None
        print(speed,cell,m,stats,flush=True)
        results.append(dict(speed=speed,cell=cell,substeps=m,tracker=stats))
    return dict(source=sha256(Path(__file__).read_bytes()).hexdigest(),
                records=sha256(data).hexdigest(),kernelChecks=3*32001,
                entries=count,tableSha256=table_hash.hexdigest(),results=results)


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    summary=audit()
    if args.write:
        TARGET.write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8',newline='\n')
    else:
        assert json.loads(TARGET.read_bytes())==summary
    print('verified',summary['entries'],'code bounds')

