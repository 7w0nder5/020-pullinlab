"""Run both RTL controllers over all one-edge edits of the archived witnesses."""
from pathlib import Path
from hashlib import sha256
import argparse
import gzip
import json
import os
import shutil
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'out'/'witness'
SOURCES=['rtl/threshold_trip.sv','rtl/cutoff_controller.sv',
         'proof/cutoff_controller_mutant.sv','validation/witness_edits.sv']


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--iv-root',type=Path)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    report=json.loads((ROOT/'validation/proof.json').read_bytes())
    source=gzip.decompress((ROOT/'validation/proof.gz').read_bytes())
    if sha256(source).hexdigest()!=report['evidenceSha256']:
        raise ValueError('Proof archive mismatch')
    evidence=json.loads(source)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='pullin-edits-') as tmp:
        env=os.environ.copy()
        if args.iv_root:
            base=args.iv_root.resolve()
            staged=Path(tmp)/'ucrt64'
            for rel in ('bin','lib/ivl'):
                shutil.copytree(base/rel,staged/rel)
            env['PATH']=str(staged/'bin')+os.pathsep+env.get('PATH','')
            compiler=staged/'bin'/'iverilog.exe'
            runtime=staged/'bin'/'vvp.exe'
        else:
            compiler='iverilog'
            runtime='vvp'
        def run(*argv,cwd=ROOT):
            return subprocess.run(argv,cwd=cwd,env=env,check=True,stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT).stdout.decode('utf-8','replace')
        version=run(compiler,'-V').splitlines()[0]
        print(version,flush=True)
        run(compiler,'-g2012','-s','witness_edits','-o','out/witness/bench.vvp',*SOURCES)
        for case in report['covers']:
            label=case['label']
            name='cover_'+label+'.stim'
            if sha256(evidence[name].encode()).hexdigest()!=case['stimulusSha256']:
                raise ValueError('Witness digest mismatch')
            (OUT/name).write_bytes(evidence[name].encode())
            result=run(runtime,'bench.vvp','+input='+name,'+output='+label+'.hex',cwd=OUT)
            n=case['stimulusRows']
            count=1+5*(n-1)
            if 'cases=%d ticks=%d'%(count,n*count) not in result:
                raise ValueError(result)
            print(label,result.splitlines()[0],flush=True)
        (OUT/'compiler.txt').write_text(version,encoding='utf-8')
    subprocess.run(['node','validation/witness-edits.mjs']+(['--write'] if args.write else []),
                   cwd=ROOT,check=True)


if __name__=='__main__':
    main()

