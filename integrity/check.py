"""RTL, generic netlist and SAT checks for the ten-delay consistency monitor."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from link import run as bench

OUT=ROOT/'out/integrity'
PAYLOAD=ROOT/'validation/consistency.gz'
SUMMARY=ROOT/'validation/consistency.json'
RTL=(*bench.RTL_SOURCES[:3],'integrity/consistency.sv','integrity/checked_link.sv')
TB='integrity/pin_tb.sv'
DEPENDENCIES=(*RTL,TB,'integrity/consistency_proof.sv','integrity/consistency.ys',
              'integrity/build.ys','integrity/check.py','fpga/expected.bin',bench.EDGE_FILE)


def cases():
    source=bench.EXPECTED.read_bytes()
    bench.validate_protocol(source)
    edges,_=bench.read_capture(source)
    yield 'original',edges,bench.CAPTURE_TICKS
    base=source[:168]
    assert base[:8]==bench.HEADER
    assert all(base[8+i*16+12]==1 and base[8+i*16+15]==15 for i in range(10))

    def edit(*where):
        data=bytearray(base)
        for record,offset in where:
            data[8+record*16+offset]^=1
        return bytes(data)

    streams={
        'baseline':base,
        'first_run':edit((0,12)),
        'last_samples':edit((9,15)),
        'combined':edit((2,12),(7,15)),
        'common':edit(*[(i,15) for i in range(10)]),
        'restart_field':edit((9,0))+base,
        'restart_order':base[:152]+base[8:24]+base,
    }
    for name,data in streams.items():
        tick=24
        state=1
        edges=[]
        for byte in data:
            for value in [0,*((byte>>i)&1 for i in range(8)),1]:
                if state!=value:
                    edges.append(tick)
                    state=value
                tick+=12
        yield name,edges,tick+200


def check_log(name,events):
    # Each scenario includes precisely one valid group except the complete stream.
    errors={'restart_field':4,'restart_order':5}
    targets={'first_run':(1,1),'last_samples':(2,9),'combined':(3,2)}
    e=errors.get(name)
    mask,first=targets.get(name,(0,0))
    original=name=='original'
    frames=5120 if original else 19 if e else 10
    groups=512 if original else 1
    end=[1+int(bool(e)),frames,groups,int(bool(e)),int(bool(mask)),81928 if original else 336 if e else 168]
    assert events[-1]==['END',*end],events[-1]
    assert len(events)==sum(end[:5])+1
    if e:
        assert ['E',24+167*120+117,e,167] in events
    assert [r[3:] for r in events if r[0]=='G']==[[mask,first]]*groups
    assert [r[2:] for r in events if r[0]=='M']==([[first,first]] if mask else [])
    if original:
        assert events[-3][0]=='R' and events[-3][2:]==[5119,81928,1]
        assert events[-2]==['G',12439545,5119,0,0]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--iv-root',type=Path,required=True)
    parser.add_argument('--yosys',required=True)
    parser.add_argument('--write',action='store_true')
    parser.add_argument('--smoke',action='store_true')
    args=parser.parse_args()
    if args.smoke and args.write:
        parser.error('Smoke run cannot replace release evidence')
    OUT.mkdir(exist_ok=True,parents=True)
    tools=bench.find_tool(args.yosys,'yosys','Yosys')
    sources={name:bench.file_hash(name) for name in DEPENDENCIES}
    bench.run([tools,'-ql','out/integrity/proof.log','integrity/consistency.ys'])
    bench.run([tools,'-ql','out/integrity/build.log','integrity/build.ys'])
    files={name:(OUT/name).read_text('utf-8') for name in ['netlist.v','proof.log','build.log']}
    assert files['proof.log'].count('SAT proof finished - no model found: SUCCESS!')==2
    cells=int(re.findall(r'^\s+(\d+) cells\s*$',files['build.log'],re.MULTILINE)[-1])
    version=bench.run([tools,'-V'])[0].splitlines()[0]
    results={}
    with TemporaryDirectory(prefix='ten-') as folder,TemporaryDirectory(dir=OUT) as tmp:
        cc,sim,env=bench.prepare_icarus(args.iv_root,Path(folder))
        iverilog=bench.run([cc,'-V'],env=env)[0].splitlines()[0]
        target=Path(tmp).relative_to(ROOT).as_posix()
        for stage,src in [('rtl',RTL),('netlist',['out/integrity/netlist.v'])]:
            bench.run([cc,'-g2012','-s','pin_tb','-o',f'{target}/{stage}.vvp',*src,TB],env=env)
        for name,edges,ticks in cases():
            if name=='original' and args.smoke:
                continue
            stimulus=f'{target}/{name}.hex'
            raw=''.join(f'{t:08x}\n' for t in edges).encode()
            (ROOT/stimulus).write_bytes(raw)

            def run(stage):
                log,seconds=bench.run([sim,f'{target}/{stage}.vvp',f'+PATH={stimulus}',
                                      f'+N={len(edges)}',f'+TOTAL={ticks}'],env=env)
                lines=log.splitlines()
                assert re.fullmatch(r'integrity/pin_tb\.sv:\d+: \$finish called at \d+ \(1ps\)',lines[-1])
                rows=[[s[0],*map(int,s[1:])] for s in (line.split() for line in lines[:-1])]
                check_log(name,rows)
                return log,rows[-1],seconds

            with ThreadPoolExecutor(max_workers=2) as pool:
                rtl,net=list(pool.map(run,['rtl','netlist']))
            assert rtl[:2]==net[:2]
            files[name+'.log']=rtl[0]
            results[name]=dict(ticks=ticks,edges=len(edges),stimulusSha256=bench.digest(raw),
                               summary=rtl[1],rtlSha256=bench.digest(rtl[0].encode()),
                               netlistSha256=bench.digest(net[0].encode()))
            print(name,rtl[1],round(rtl[2],2),round(net[2],2),flush=True)
    if args.smoke:
        return
    report=dict(format='PullInLab/Consistency/1',sources=sources,results=results,
                yosys=version,iverilog=iverilog,cells=cells,
                digests={k:bench.digest(v.encode()) for k,v in files.items()})
    if args.write:
        PAYLOAD.write_bytes(gzip.compress(json.dumps(files,sort_keys=True).encode(),mtime=0))
        SUMMARY.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    else:
        saved=json.loads(SUMMARY.read_bytes())
        assert saved['sources']==sources
        for name,result in results.items():
            prior=saved['results'][name]
            for key in ('ticks','edges','stimulusSha256','summary'):
                assert prior[key]==result[key]
            old=json.loads(gzip.decompress(PAYLOAD.read_bytes()))[name+'.log']
            assert old.splitlines()[:-1]==files[name+'.log'].splitlines()[:-1]


if __name__=='__main__':
    main()
