"""Independent half-cell bitmap reference for one substituted reading."""
from argparse import ArgumentParser
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import gzip
import json
import sys
import numpy as np

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(ROOT))
from validation.envelope import codes

SOURCE=ROOT/'validation/tube.gz'
REPORT=HERE/'reference.json'
N=384
FULL=(1<<16001)-1

@lru_cache(maxsize=16384)
def dilate(x,r):
    # Each bit is 50 ppm. After every iteration all integer offsets
    # between -reach and +reach are covered. Enlarging a clipped set at
    # an edge does not need points beyond the physical domain.
    if x==FULL or not x:
        return x
    reach=0
    while reach<r:
        jump=min(2*reach+1,r-reach)
        x=x | (x<<jump) | (x>>jump)
        reach+=jump
    return x&FULL

def make_table(width):
    lo,hi=codes(500,100,2,width)
    cells=[]
    masks=[0]*8192
    for j,(u,v) in enumerate(zip(lo.tolist(),hi.tolist())):
        assert 1<=u<=v<8191
        cells.append(((1<<(v-u+3))-1)<<(u-1))
        for code in range(u-1,v+2):
            masks[code]|=7<<(j*2)
    assert len(cells)==8000
    return masks,cells

def study(run,tables):
    readings=run['readings']
    ticks=[s[0] for s in readings]
    width=[s[1] for s in readings]
    values=[s[2] for s in readings]
    travel=[0]+[(v-u)*10 for u,v in zip(ticks,ticks[1:])]
    assert len(values)==N and all(travel[j]==10*(width[j]+1) for j in range(1,N))
    nominal=[tables[w][0][k] for w,k in zip(width,values)]
    @lru_cache(maxsize=8192)
    def projection(w,positions):
        result=0
        cells=tables[w][1]
        # Union the codes of all closed cells touched by the bitmap.
        # A single endpoint includes the cells on both sides.
        while positions:
            x=(positions&-positions).bit_length()-1
            shifted=positions>>x
            n=(shifted^(shifted+1)).bit_length()-1
            assert x%2==0 and (x+n-1)%2==0
            for j in range(max(0,x//2-1),min(8000,(x+n-1)//2+1)):
                result|=cells[j]
            positions^=((1<<n)-1)<<x
        return result

    def bridges(index,mask):
        # Skip the test point itself in both independent sweeps.
        right=[0]*N
        suffix=FULL
        for j in range(N-1,-1,-1):
            right[j]=suffix
            suffix=dilate(suffix&(mask if j==index else nominal[j]),travel[j])
        prefix=FULL
        for j in range(N):
            prefix=dilate(prefix,travel[j])
            yield projection(width[j],prefix&right[j])
            prefix&=mask if j==index else nominal[j]
        assert bool(prefix)==bool(suffix)

    def as_bits(words):
        packed=b''.join(x.to_bytes(1024,'little') for x in words)
        return np.unpackbits(np.frombuffer(packed,np.uint8),bitorder='little').reshape((N,8192))
    base=list(bridges(-1,0))
    clean=as_bits(base).astype(bool)
    assert all(clean[i,v] for i,v in enumerate(values))
    # With one erased reading j, compute every code allowed elsewhere
    # in a single pass. The erased position itself can take any value.
    counts=np.zeros((N,8192),dtype='<u2')
    for j in range(N):
        words=list(bridges(j,FULL))
        words[j]=(1<<8192)-1
        counts+=as_bits(words)
    assert counts.min()>=1 and np.all(counts[clean]==N)
    counts[clean]=0
    silent=int(clean.sum())-N
    unique=int((counts==1).sum())
    ambiguous=int((counts>1).sum())
    assert silent+unique+ambiguous==N*8191
    print(run['order'],'all substitutions',silent,unique,ambiguous,flush=True)

    @lru_cache(maxsize=16384)
    def flips(bits,value):
        return sum(1<<k for k in range(13) if (bits>>(value^(1<<k)))&1)
    results=np.zeros((N,13,N),dtype='<u2')
    categories=[0,0,0,0]
    max_ways=0
    for i,v in enumerate(values):
        for bit in range(13):
            edit=v^(1<<bit)
            if counts[i,edit]==1:
                # No other index can possibly restore the path.
                results[i,bit,i]=flips(base[i],edit)
            else:
                paths=bridges(i,tables[width[i]][0][edit])
                results[i,bit]=[flips(word,edit if i==j else values[j]) for j,word in enumerate(paths)]
            row=results[i,bit]
            assert row[i]&(1<<bit)
            positions=int(np.count_nonzero(row))
            ways=sum(int(x).bit_count() for x in row)
            category=0 if clean[i,edit] else 1 if positions>1 else 2 if ways>1 else 3
            categories[category]+=1
            if category:
                max_ways=max(max_ways,ways)
    return dict(allCodes=[silent,unique,ambiguous],bits=categories,maxDetectedWays=max_ways,
        countSha256=sha256(counts.tobytes()).hexdigest(),flipSha256=sha256(results.tobytes()).hexdigest())

def audit():
    tables={w:make_table(w) for w in [1,29]}
    source=SOURCE.read_bytes()
    runs=json.loads(gzip.decompress(source))['orders']
    deps=[Path(__file__),ROOT/'validation/envelope.py',SOURCE]
    return dict(schema=1,sources={p.relative_to(ROOT).as_posix():sha256(p.read_bytes()).hexdigest() for p in deps},
        orders={k:study(runs[k],tables) for k in ['AB','BA']})

if __name__=='__main__':
    p=ArgumentParser(description=__doc__)
    p.add_argument('--write',action='store_true')
    args=p.parse_args()
    report=audit()
    if args.write:
        REPORT.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8',newline='\n')
    else:
        assert json.loads(REPORT.read_bytes())==report
    print(report['orders'])
