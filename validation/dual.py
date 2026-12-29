"""Rebuild the joint observation enumeration with a local C++17 compiler."""
from argparse import ArgumentParser
from hashlib import sha256
from itertools import product
from pathlib import Path
from tempfile import TemporaryDirectory
import gzip
import json
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parent
SOURCE=ROOT/'dual.cpp'
OUTPUT=ROOT/'dual.gz'
OPTIONS=['-std=c++17','-O3','-ffp-contract=off','-Wall','-Wextra','-Wpedantic']
SETTINGS=list(product([1,2,4,8,16,32],[.25,.5,1,2,4,8,16],[0,25,100]))


def generate(compiler):
    sources={path.name:sha256(path.read_bytes()).hexdigest() for path in (SOURCE,Path(__file__))}
    version=subprocess.check_output([compiler,'--version']).decode().splitlines()[0]
    cases=[]
    with TemporaryDirectory(prefix='dual-meter-') as work:
        exe=Path(work)/('dual.exe' if sys.platform=='win32' else 'dual')
        subprocess.run([compiler,*OPTIONS,str(SOURCE),'-o',str(exe)],check=True)
        for i,(rc,h,p) in enumerate(SETTINGS):
            lines=subprocess.check_output([exe],input=f'{rc} {h} {p}\n',text=True).splitlines()
            rows=[]
            for line in lines:
                a,b,e,c,n,l,d,q=line.split()
                rows.append([int(a),int(b),int(e),int(c),int(n),int(l),float(d),float(q)])
            assert len(rows)==768
            cases.append(dict(rc=rc,h=h,p=p,rows=rows))
            if (i+1)%21==0:
                print(i+1,'circuits',flush=True)
    return dict(compiler=version,options=OPTIONS,sources=sources,cases=cases)


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--compiler',default='g++')
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    compiler=shutil.which(args.compiler)
    if not compiler:
        raise FileNotFoundError('Pass --compiler with a C++17 compiler')
    result=generate(compiler)
    if args.write:
        OUTPUT.write_bytes(gzip.compress(json.dumps(result,allow_nan=False,separators=(',',':')).encode(),mtime=0))
    else:
        reference=json.loads(gzip.decompress(OUTPUT.read_bytes()))
        assert result['sources']==reference['sources']
        for x,y in zip(result['cases'],reference['cases'],strict=True):
            assert [x[k] for k in ['rc','h','p']]==[y[k] for k in ['rc','h','p']]
            for a,b in zip(x['rows'],y['rows'],strict=True):
                assert a[:6]==b[:6] and max(abs(a[i]-b[i]) for i in (6,7))<1e-9
    print(sum(r[4] for case in result['cases'] for r in case['rows']),'observation visits')
    print(OUTPUT.stat().st_size,'bytes',sha256(OUTPUT.read_bytes()).hexdigest())
