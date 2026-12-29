"""Cross-check all single-bit record faults against the actual SystemVerilog parser."""
import argparse
import gzip
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from link import run as bench

SOURCES=['link/pl20_parser.sv','integrity/consistency.sv','integrity/fault_tb.sv']
ARCHIVE=ROOT/'validation/faults.gz'
REPORT=ROOT/'validation/faults.json'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--iv-root',type=Path,required=True)
    parser.add_argument('--write',action='store_true')
    parser.add_argument('--smoke',action='store_true')
    args=parser.parse_args()
    if args.smoke and args.write:
        parser.error('A partial run cannot replace the archive')
    expected=bench.EXPECTED.read_bytes()
    bench.validate_protocol(expected)
    count=12 if args.smoke else 5120
    (ROOT/'out').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='faults-') as tool_dir,TemporaryDirectory(dir=ROOT/'out') as folder:
        cc,sim,env=bench.prepare_icarus(args.iv_root,Path(tool_dir))
        version=bench.run([cc,'-V'],env=env)[0].splitlines()[0]
        temp=Path(folder).relative_to(ROOT).as_posix()
        program=temp+'/fault.vvp'
        stimulus=temp+'/source.hex'
        results=temp+'/results.txt'
        bench.write_hex(ROOT/stimulus,expected)
        bench.run([cc,'-g2012','-s','fault_tb','-o',program,*SOURCES],env=env)
        log,time=bench.run([sim,program,'+SOURCE='+stimulus,'+OUTPUT='+results,f'+FRAMES={count}'],env=env)
        rows=(ROOT/results).read_text('ascii').splitlines()
        assert len(rows)==count*128
        raw=bytearray()
        accepted=rejected=disagreements=0
        for line in rows:
            code,mask,first=map(int,line.split())
            assert code in (0,4,5) and 0<=mask<32 and 0<=first<10
            assert (mask==0)==(first==0)
            assert not code or not mask
            raw.extend((code,mask,first))
            accepted+=int(not code)
            rejected+=int(bool(code))
            disagreements+=int(bool(mask))
        assert log.splitlines()[0]==f'DONE {count} {accepted} {rejected} {disagreements}',log[:200]
    summary=dict(format='PullInLab/Faults/1',frames=count,mutations=len(rows),
        accepted=accepted,rejected=rejected,disagreements=disagreements,sha256=bench.digest(raw),
        sourceSha256={name:bench.file_hash(name) for name in [*SOURCES,'integrity/faults.py','fpga/expected.bin']})
    print(summary,flush=True)
    if args.smoke:
        return
    if args.write:
        ARCHIVE.write_bytes(gzip.compress(bytes(raw),mtime=0))
        REPORT.write_text(json.dumps(dict(**summary,tool=version,seconds=time),indent=2)+'\n',encoding='utf-8')
    else:
        prior=json.loads(REPORT.read_bytes())
        assert all(prior[k]==v for k,v in summary.items())
        assert gzip.decompress(ARCHIVE.read_bytes())==raw


if __name__=='__main__':
    main()
