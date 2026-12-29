"""Reconstruct each transition of the compressed pulse ROM and compare to 60-digit arithmetic."""
from pathlib import Path
from decimal import localcontext
from hashlib import sha256
import gzip
import json
import struct
import sys

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
sys.path.insert(0,str(ROOT))
from pulse.decimal_check import timing

CASES=[('stretch',240,67,25),('stretch',240,67,0),('stretch',300,79,25),('stress',240,50,25),
       ('stretch',240,67,100),('stretch',240,67,200),('stretch',300,79,100),('stress',240,50,150)]


def read(name):
    return [int(s,16) for s in (HERE/name).read_text('ascii').splitlines()]


def check():
    limits=json.loads(gzip.decompress((ROOT/'pulse/mechanical.gz').read_bytes()))
    heads=read('blocks.hex')
    stream=read('stream.hex')
    assert len(heads)==1024 and len(stream)==4096
    used=[0]*4096
    tables=[]
    for p,(model,length,pct,shunt) in enumerate(CASES):
        records=next(r for r in limits if r['model']==model and r['lengthUm']==length)
        energy=min(v[2] for v in records['rows'][pct-1])
        values=[24000]
        for j in range(128):
            cell=heads[p*128+j]
            base=cell>>21
            bias=(cell>>15)&63
            offset=cell&4095
            depth=(cell>>12)&7
            assert depth<=6 and base==values[-1]
            for i in range(depth*4):
                used[offset+i]+=1
            differences=[]
            for k in range(64):
                amount=bias
                for plane in range(depth):
                    word=stream[offset+plane*4+k//16]
                    amount+=((word>>(k%16))&1)*(1<<plane)
                differences.append(amount)
                values.append(values[-1]-amount)
            assert min(differences)==bias
            assert (max(differences)-bias).bit_length()==depth
        for width in range(1,8193):
            v=min(24000,timing(pct,shunt,width,energy))
            assert v==values[width],(p,width,v,values[width])
        tables.append(values)
    assert all(used[:3348]) and not any(used[3348:]) and not any(stream[3348:])
    assert sum(used)==4340
    wire=(HERE/'expected.bin').read_bytes()
    assert struct.unpack_from('>8s4H',wire)==(b'PL20P001',512,8,8193,64)
    replay=read('replay.hex')
    assert len(replay)==512 and len(wire)==8208
    for j,item in enumerate(replay):
        p,w,mv=item>>29,(item>>15)&16383,item&32767
        bad=w>8192 or mv>24000
        limit=0 if bad else tables[p][w]
        block=128*p+((w-1)//64 if 0<w<=8192 else 0)
        width=(heads[block]>>12)&7
        delay=1 if bad or w==0 or width==0 else 2+4*width
        verdict=2 if bad else int(mv<=limit)
        assert struct.unpack_from('>8H',wire,16*(j+1))==(j,p,w,mv,limit,block,delay,verdict)
    raw=b''.join(struct.pack('>8193H',*v) for v in tables)
    return dict(checked=len(raw)//2,sha256=sha256(raw).hexdigest(),shared=sum(v>1 for v in used),
                maxReads=max(used),storageBits=36*len(heads)+16*sum(v>0 for v in used))


if __name__=='__main__':
    with localcontext() as ctx:
        ctx.prec=60
        report=check()
    print(json.dumps(report))
    name=HERE/'decimal.json'
    if sys.argv[1:]==['--write']:
        name.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8',newline='\n')
    elif len(sys.argv)==1:
        assert json.loads(name.read_bytes())==report
    else:
        raise SystemExit('Use --write or no arguments')
