"""Build the independent voltage-state delay reference with a local C++17 compiler."""
import argparse
from collections import Counter
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

ROOT=Path(__file__).resolve().parents[1]
FILE=ROOT/'validation/recovery.cpp'
SUMMARY=ROOT/'validation/recovery.json'
DATA=ROOT/'validation/recovery.gz'
FLAGS=['-std=c++17','-O3','-Wall','-Wextra','-Wpedantic','-ffp-contract=off']
# (final command in % Vpi, damping in thousandths, rise in quarter cycles)
INPUTS=[(96,25,0),(98,5,0),(102,25,0),(125,0,0),(101,214,2),
        (105,100,1),(102,25,16),(125,500,32),(100,0,8)]
LEVELS=[4,8,16,32,64,128,256,512]
SHUNTS=[0,25,100]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler',default='g++')
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    compiler=shutil.which(args.compiler)
    if not compiler:
        raise FileNotFoundError('Pass --compiler with a C++17 compiler')
    version=subprocess.check_output([compiler,'--version']).decode().splitlines()[0]
    inputs=''.join(f'{v} {d} {r*128} {p} {s}\n' for v,d,r in INPUTS for p in SHUNTS for s in LEVELS)
    paths=len(INPUTS)*len(SHUNTS)*len(LEVELS)
    schema=dict(protocol=1,inputs=INPUTS,shunts=SHUNTS,levels=LEVELS,paths=paths,
                resolution=[2048,4096],compiler=version,flags=FLAGS,
                sources={path.name:sha256(path.read_bytes()).hexdigest()
                         for path in [FILE,Path(__file__).resolve()]})
    with TemporaryDirectory(prefix='recovery-') as folder:
        binary=Path(folder)/('verify.exe' if os.name=='nt' else 'verify')
        records=Path(folder)/'records.dat'
        events=Path(folder)/'actions.dat'
        subprocess.run([compiler,*FLAGS,str(FILE),'-o',str(binary)],check=True)
        baseline=None
        for resolution in schema['resolution']:
            subprocess.run([str(binary),str(resolution),str(records),str(events)],input=inputs.encode(),check=True)
            raw=records.read_bytes()
            digest=sha256()
            totals=Counter()
            with events.open('rb') as stream:
                while block:=stream.read(1024*1024):
                    totals.update(block)
                    digest.update(block)
            actions=sum(totals.values())
            assert actions==paths*len(LEVELS)*128*512 and set(totals)<=set(range(5))
            result=dict(bytes=len(raw),recordsSha256=sha256(raw).hexdigest(),
                        actions=actions,actionsSha256=digest.hexdigest(),counts=[totals[i] for i in range(5)])
            print(resolution,result,flush=True)
            if baseline is not None:
                if baseline!=result or raw!=first:
                    at=next((i for i,(a,b) in enumerate(zip(first,raw)) if a!=b),None)
                    raise ValueError(f'Grid refinement differs at record byte {at}')
            else:
                baseline=result
                first=raw
    schema.update(result)
    if args.write:
        SUMMARY.write_text(json.dumps(schema,indent=2)+'\n',encoding='utf-8')
        DATA.write_bytes(gzip.compress(raw,mtime=0))
    else:
        prior=json.loads(SUMMARY.read_bytes())
        for key in result:
            assert prior[key]==result[key],key
        assert gzip.decompress(DATA.read_bytes())==raw


if __name__=='__main__':
    main()
