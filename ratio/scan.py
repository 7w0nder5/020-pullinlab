"""Independently compare all programmed pages with duration/reference.gz."""
from pathlib import Path
import gzip
import hashlib
import json
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
JS="""import {ratioReference,ratioPage} from './ratio/generate.mjs'
const rows=ratioReference()
for(let p=0;p<94;p++)process.stdout.write(ratioPage(p,rows).rom)
"""


def verify(exe):
    images=subprocess.check_output(['node','--input-type=module','--eval',JS],cwd=ROOT)
    size=2048*13
    assert len(images)==94*size
    pages=json.loads((ROOT/'ratio/pages.json').read_bytes())
    rows=json.loads(gzip.decompress((ROOT/'duration/reference.gz').read_bytes()))['rows']
    inputs=[]
    for page in range(94):
        rom=images[page*size:(page+1)*size]
        assert hashlib.sha256(rom).hexdigest()==pages['pages'][page]['sha256']
        if page==57:
            assert rom==(ROOT/'ratio/ratios.hex').read_bytes()
        for address,word in enumerate(rom.decode('ascii').splitlines()):
            mv=256*page+address%256
            p=q=direct=0
            if 1<=mv<=24000:
                p,q,_,_,direct,*_=rows[(address//256)*24000+mv-1]
            inputs.append(f'{p} {q} {direct} {word}\n')
    raw=subprocess.check_output([exe],input=''.join(inputs).encode('ascii'))
    result=list(map(int,raw.split()))
    assert result==[pages['valid'],pages['reduced'],pages['passes'],192000*8254]
    print('verified rows, shortened fractions, passes, integer boundaries',*result)


if __name__=='__main__':
    if len(sys.argv)!=2:
        raise SystemExit('Use scan.py PATH_TO_SCANNER')
    verify(Path(sys.argv[1]).resolve())
