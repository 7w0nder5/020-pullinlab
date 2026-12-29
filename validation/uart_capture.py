"""Capture simulated TX edges for board RTL and its generic netlist."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
import gzip
import json
import shutil
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'fpga'))
from bench import copy_design, copy_iverilog, run, sha, RTL, generation_check

HERE = ROOT / 'validation'
TEST = HERE / 'uart_trace_tb.sv'
LIMIT = 15_000_000
DATA = ROOT / 'fpga' / 'expected.bin'


def acquire(iv_root, source):
    begin = perf_counter()
    with TemporaryDirectory(prefix='pullinlab-tx-') as name:
        temp = Path(name)
        if iv_root:
            compiler, runtime, env = copy_iverilog(iv_root, temp/'iv')
        else:
            compiler, runtime, env = 'iverilog', 'vvp', None
        stage = temp / 'work'
        stage.mkdir()
        copy_design(stage)
        shutil.copyfile(TEST, stage/TEST.name)
        if source is None:
            files = [Path(f).name for f in RTL]
        else:
            shutil.copyfile(source, stage/'netlist.v')
            files = ['netlist.v']
        run([compiler,'-g2012','-s','uart_trace_tb','-o','edges.vvp',*files,TEST.name], stage, env)
        run([runtime,'edges.vvp'], stage, env)
        edges = list(map(int, (stage/'edges.txt').read_bytes().splitlines()))
        print('netlist' if source else 'RTL',len(edges),'edges',round(perf_counter()-begin,2),'s',flush=True)
        return edges


def verify(edges):
    # At nominal baud, reconstruct every bit and require every TX transition
    # inside a byte to lie on the 12-clock boundary for that symbol.
    expected = DATA.read_bytes()
    index, end = 0, 0
    starts = []
    for j, code in enumerate(expected):
        tick = edges[index]
        if tick < end:
            raise ValueError(f'Overlapping byte {j}')
        starts.append(tick)
        levels = [0] + [(code>>i)&1 for i in range(8)] + [1]
        last = 1
        for k, level in enumerate(levels):
            if level != last:
                if edges[index] != tick+12*k:
                    raise ValueError(f'Wrong TX transition at byte {j}, bit {k}')
                index += 1
            last = level
        end = tick+120
    if index != len(edges) or end+1900 > LIMIT:
        raise ValueError('Unexpected tail of UART capture')
    return starts


def main():
    p = ArgumentParser(description=__doc__)
    p.add_argument('--iv-root',type=Path)
    p.add_argument('--netlist',type=Path,default=ROOT/'out/fpga/netlist.v')
    p.add_argument('--write',action='store_true')
    args = p.parse_args()
    record = json.loads((ROOT/'fpga/implementation.json').read_bytes())
    if sha(args.netlist) != record['results']['synthesis']['netlistSha256']:
        raise ValueError('Use the netlist recorded by fpga/bench.py all')
    if generation_check() != record['generation']:
        raise ValueError('Regenerate the board evidence first')
    with ThreadPoolExecutor(max_workers=2) as pool:
        rtl, net = pool.map(lambda path: acquire(args.iv_root,path), (None,args.netlist))
    if rtl != net:
        raise ValueError('Edge trace differs between RTL and netlist')
    starts = verify(rtl)
    deltas = [b-a for a,b in zip([0]+rtl,rtl)]
    raw = struct.pack('<'+'H'*len(deltas),*deltas)
    summary = dict(format='PullInLab/TX/1',ticks=LIMIT,transitions=len(rtl),bytes=len(starts),
                   firstStart=starts[0],lastStart=starts[-1],lastEdge=rtl[-1],maxGap=max(deltas),
                   tickDifferences=0,edgeSha256=sha256(raw).hexdigest(),netlistSha256=sha(args.netlist),
                   sourceSha256={str(f.relative_to(ROOT).as_posix()):sha(f) for f in
                                 (TEST,Path(__file__).resolve(),DATA,ROOT/'fpga/implementation.json')})
    target = HERE/'uart-edges.gz'
    report = HERE/'uart.json'
    if args.write:
        target.write_bytes(gzip.compress(raw,compresslevel=9,mtime=0))
        report.write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8',newline='\n')
    elif gzip.decompress(target.read_bytes()) != raw or json.loads(report.read_bytes()) != summary:
        raise ValueError('Stale TX evidence')
    print(json.dumps(summary))


if __name__ == '__main__':
    main()

