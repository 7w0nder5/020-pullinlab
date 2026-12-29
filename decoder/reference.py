"""Rebuild the accepted stream directly from high precision charge thresholds."""
from decimal import Decimal as D, localcontext
from hashlib import sha256
from pathlib import Path
import json
import struct

HERE=Path(__file__).resolve().parent


def reference():
    with localcontext() as context:
        context.prec=55
        def curve(duration):
            def voltage(u):
                g=1-u
                return (1+g/4)*(1-(-duration*g/(4+g)).exp())/(1+D('4.25')*g)
            scale=1024/voltage(D(0))
            def raw(u):
                return voltage(u)*scale
            def code(u):
                return int(raw(u)+D('.5'))
            return raw,code
        short,first=curve(1)
        long,second=curve(29)
        edges={D(0),D('.8')}
        # Separate the increasing and decreasing parts of the long pulse
        # within its top bin. The smooth peak lies inside that bin.
        def sweep(raw,code,low,high):
            for k in range(code(low),code(high)):
                a,b=low,high
                target=D(k)+D('.5')
                for _ in range(130):
                    mid=(a+b)/2
                    if raw(mid)<target:
                        a=mid
                    else:
                        b=mid
                edges.add((a+b)/2)
        sweep(short,first,D('.8'),D(0))
        sweep(long,second,D(0),D('.79'))
        sweep(long,second,D('.8'),D('.79'))
        bounds=sorted(edges)
        assert len(bounds)==1211
        # Every open region has one true pair. Enumerate its 3x3 reported
        # pairs. Each pair must cover consecutive regions, with no gap.
        seen={}
        for i,(a,b) in enumerate(zip(bounds,bounds[1:])):
            mid=(a+b)/2
            x,y=first(mid),second(mid)
            for u in [x-1,x,x+1]:
                for v in [y-1,y,y+1]:
                    if (u,v) in seen:
                        assert seen[u,v][1]==i
                        seen[u,v][1]=i+1
                    else:
                        seen[u,v]=[i,i+1]
        data=bytearray(b'PL20D001')
        widths=[]
        for (a,b),(start,end) in sorted(seen.items()):
            lo=int(bounds[start]*65536)
            hi=int((bounds[end]*65536).to_integral_value(rounding='ROUND_CEILING'))
            data.extend(struct.pack('>HHHH',a,b,lo,hi))
            widths.append(hi-lo)
        assert data==(HERE/'expected.bin').read_bytes()
        distances=[abs(v*65536-(v*65536).to_integral_value()) for v in bounds[1:]]
        return dict(precision=context.prec,edges=len(bounds),records=len(seen),widest=max(widths),
                    minSeparation=float(min(b-a for a,b in zip(bounds,bounds[1:]))),
                    minGridDistance=float(min(distances)),sha256=sha256(data).hexdigest())


if __name__=='__main__':
    print(json.dumps(reference()))
