"""Independent proof of the minimum wiring count for this fixed memory layout."""
from collections import Counter
from itertools import combinations
from pathlib import Path
import json
import sys

ROOT=Path(__file__).resolve().parents[1]
DATA=(3,5,6,7,9,10,11,12,13,14,15,17,18,19)


def constraints():
    # Enumerate all 31 choose 4 supports. Positions 20 through 30
    # carry the eleven stored tag bits. Position 31 is overall parity.
    for support in combinations(range(1,32),4):
        if any(sum((p>>b)&1 for p in support if p!=31)%2 for b in range(5)):
            continue
        bits=tuple(i for i,p in enumerate(DATA) if p in support)
        tag=sum(1<<(p-20) for p in support if 20<=p<=30)
        yield bits,tag


def fourteen_possible(rows):
    # Independently assign one tag bit to each voltage bit. Use a
    # different variable order and a bitset of remaining choices.
    order=(13,12,11,10,9,8,7,6,5,4,3,2,1,0)
    rules={k:[] for k in order}
    for bits,t in rows:
        if not bits:
            assert t
            continue
        rules[min(bits)].append((bits[1:],t))
    values=[0]*14
    nodes=0

    def test(depth):
        nonlocal nodes
        nodes+=1
        if depth==14:
            return True
        k=order[depth]
        options=2047
        for indices,t in rules[k]:
            for j in indices:
                t^=values[j]
            if t and t&(t-1)==0:
                options &= ~t
            if not options:
                return False
        while options:
            values[k]=options&-options
            options^=values[k]
            if test(depth+1):
                return True
        return False

    assert not test(0)
    return nodes


def encode_value(value,cols):
    y=0
    for i,c in enumerate(cols):
        if value>>i&1:
            y^=c
    word=sum(1<<(p-1) for i,p in enumerate(DATA) if value>>i&1) | y<<19
    for k in range(5):
        q=1<<k
        if sum((word>>(p-1))&1 for p in range(1,31) if p&q)%2:
            word|=1<<(q-1)
    return word | ((word.bit_count()&1)<<30)


def main():
    cols=json.loads((ROOT/'fold/wiring.json').read_text('utf8'))['fifteen']['columns']
    assert len(cols)==14 and all(0<=c<2048 for c in cols)
    assert sum(c.bit_count() for c in cols)==15
    assert max(sum(c>>k&1 for c in cols) for k in range(11))==2
    rows=list(constraints())
    assert len(rows)==1085
    forced={bits[0] for bits,t in rows if len(bits)==1 and not t}
    assert forced==set(range(14))-{10}
    for k in (11,12,13):
        # If column 10 is zero, a one-hot mask is impossible for k.
        tags={t for bits,t in rows if bits in ((k,),(10,k))}
        assert {1<<j for j in range(11)}<=tags
    for bits,t in rows:
        for j in bits:
            t^=cols[j]
        assert t
    nodes=fourteen_possible(rows)
    weights=Counter(encode_value(i,cols).bit_count() for i in range(1,16384))
    assert min(weights)==6
    result=dict(nodes=nodes,weights=dict(sorted(weights.items())))
    data=(json.dumps(result,indent=2)+'\n').encode()
    file=ROOT/'fold/distance.json'
    if sys.argv[1:]==['--write']:
        file.write_bytes(data)
    elif len(sys.argv)==1:
        assert file.read_bytes()==data
    else:
        raise SystemExit('Use --write or no arguments')
    print(result)


if __name__=='__main__':
    main()
