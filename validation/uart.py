"""Generate independent hashes for each receiver operating point."""
import argparse
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
REPORT = HERE / 'uart-reference.json'
SOURCES = ('validation/uart.cpp','validation/uart.py','validation/uart-edges.gz',
           'validation/uart.json','fpga/expected.bin','src/uart.mjs')
FLAGS = ['-std=c++17','-O3','-Wall','-Wextra','-Wpedantic']
CASES = [(ppm, phase) for ppm in (-100000,-60000,-50000,-45000,-43751,-43750,-43749,
         -20000,0,20000,55555,55556,56000,60000,75000,100000) for phase in (0,1,7,15)]


def digest(blob):
    return sha256(blob).hexdigest()


def generate(compiler):
    command = shutil.which(compiler)
    if not command:
        raise ValueError('C++17 compiler required')
    release = subprocess.check_output([command,'--version']).decode().splitlines()[0]
    hashes = {path:digest((ROOT / path).read_bytes()) for path in SOURCES}
    with tempfile.TemporaryDirectory(prefix='pullinlab-uart-') as folder:
        base = Path(folder)
        program = base / ('uart.exe' if os.name == 'nt' else 'uart')
        shutil.copyfile(HERE/'uart.cpp',base/'uart.cpp')
        subprocess.run([command,*FLAGS,'uart.cpp','-o',str(program)],cwd=base,check=True)
        shutil.copyfile(ROOT/'fpga/expected.bin',base/'expected.bin')
        (base/'edges.raw').write_bytes(gzip.decompress((HERE/'uart-edges.gz').read_bytes()))
        settings = ''.join(f'{ppm} {phase}\n' for ppm, phase in CASES)
        text = subprocess.check_output([str(program)],input=settings,text=True,cwd=base)
        words = (base/'received.raw').read_bytes()
    size = 81928*2
    if len(words)!=len(CASES)*size or len(text.splitlines())!=len(CASES):
        raise ValueError('Reference length')
    rows = []
    for i, line in enumerate(text.splitlines()):
        ppm,phase,good,bad_data,bad_stop,missed,extra,first = map(int,line.split())
        if (ppm,phase)!=CASES[i] or good+bad_data+bad_stop+missed!=81928:
            raise ValueError('Receiver case mismatch')
        rows.append(dict(errorPpm=ppm,phase=phase,good=good,badData=bad_data,badStop=bad_stop,
                         missed=missed,extra=extra,first=None if first<0 else first,
                         sha256=digest(words[i*size:(i+1)*size])))
    return dict(compiler=release,flags=FLAGS,sourcesSha256=hashes,rows=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compiler',default='g++')
    parser.add_argument('--write',action='store_true')
    args = parser.parse_args()
    ref = generate(args.compiler)
    if args.write:
        REPORT.write_text(json.dumps(ref,indent=2)+'\n',encoding='utf-8',newline='\n')
    else:
        saved = json.loads(REPORT.read_bytes())
        for key in ('flags','sourcesSha256','rows'):
            if ref[key]!=saved[key]:
                raise ValueError('Stale receiver data '+key)
    print(len(ref['rows']), 'cases,',81928*len(ref['rows']),'byte positions')


if __name__=='__main__':
    main()

