"""Enumerate clock ratios by duration and RC with exact multiplicities for tail."""
from pathlib import Path
from hashlib import sha256
import json
import gzip
import sys
import numpy as np

HERE=Path(__file__).resolve().parent
OUTPUT=HERE/'rounding.gz'


def build():
    # Rows correspond to one total duration, columns to one RC floor.
    # Bucket 8193 collects every out-of-domain width.
    rc=np.arange(1,16384,dtype=np.int32)
    both=np.zeros((3,8194),dtype=np.int64)
    for first in range(1,8255,64):
        n=np.arange(first,min(8255,first+64),dtype=np.int32)[:,None]
        q=n*1024
        mult=np.minimum(n,8191)-np.maximum(1,n-63)+1
        nominal=(n<=8191)*64
        up=np.minimum((q+rc-1)//rc,8193)
        down=np.minimum(q//rc,8193)
        for values,factor,target in [(up,mult,both[0]),(down,mult,both[1]),(up,nominal,both[2])]:
            # Each bin sum stays well inside the exact integer range of a double.
            hits=np.bincount(values.ravel(),np.broadcast_to(factor,values.shape).ravel(),minlength=8194)
            assert np.all(hits==np.floor(hits))
            target+=hits.astype(np.int64)
    count=8191*64*16383
    assert np.all(both.sum(axis=1)==count)
    return dict(triples=count,checked=both[0].tolist(),floor=both[1].tolist(),noTail=both[2].tolist(),
                source=sha256(Path(__file__).read_bytes()).hexdigest())


if __name__=='__main__':
    report=build()
    if sys.argv[1:]==['--write']:
        OUTPUT.write_bytes(gzip.compress(json.dumps(report,separators=(',',':')).encode(),mtime=0))
    elif len(sys.argv)==1:
        assert report==json.loads(gzip.decompress(OUTPUT.read_bytes()))
    else:
        raise SystemExit('Use --write or no arguments')
    print(report['triples'],[(k,report[k][-1]) for k in ('checked','floor','noTail')])
