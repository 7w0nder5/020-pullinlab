"""Offline RTL, generic netlist, control proofs and iCE40 placement for the beam limit lookup."""
from argparse import ArgumentParser
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import gzip
import json
import os
import shutil
import struct
import sys

ROOT=Path(__file__).resolve().parents[1]
HERE=ROOT/'packed'
OUT=ROOT/'out/packed'
sys.path.insert(0,str(ROOT))
from fpga import bench

FILES=('packed.sv','properties.sv','proof.ys','board.sv','blocks.hex','stream.hex',
       'model.mjs','expected.bin','generation.json','generate.mjs',
       'vectors.mjs','check.py','decimal_check.py','decimal.json','board_tb.sv','packed_tb.sv','replay.hex')
DEPENDENCIES=tuple('packed/'+f for f in FILES)+(
    'fpga/icebreaker.pcf','fpga/bench.py','pulse/mechanical.gz','pulse/decimal_check.py','validation/refit.json',
    'src/pulse.mjs','src/barrier.mjs','src/robust.mjs')
SUMMARY=HERE/'hardware.json'
TRACE=HERE/'edges.gz'


def stage_files(path):
    for name in FILES:
        shutil.copyfile(HERE/name,path/name)


def hash_sources():
    return {name:bench.sha(ROOT/name) for name in DEPENDENCIES}


def compile_circuit(yosys):
    with TemporaryDirectory(prefix='packed-build-') as folder:
        path=Path(folder)
        stage_files(path)
        proof=bench.run([yosys,'-s','proof.ys'],path).stdout
        (OUT/'proof.log').write_bytes(proof)
        if proof.count(b'SAT proof finished - no model found: SUCCESS!')!=7:
            raise RuntimeError('Expected seven proof results')
        generic='read_verilog -sv packed.sv board.sv; hierarchy -top packed_board; proc; opt; memory_dff; memory_collect; opt; write_verilog -noattr generic.v'
        synth='read_verilog -sv packed.sv board.sv; synth_ice40 -top packed_board -json design.json'
        log=bench.run([yosys,'-p',generic],path).stdout
        log+=bench.run([yosys,'-p',synth],path).stdout
        (OUT/'synth.log').write_bytes(log)
        for f in ['generic.v','design.json']:
            shutil.copyfile(path/f,OUT/f)
    design=json.loads((OUT/'design.json').read_bytes())
    counts=Counter(c['type'] for c in design['modules']['packed_board']['cells'].values())
    print('synthesis',dict(counts),flush=True)
    return dict(cells=dict(counts),genericSha256=bench.sha(OUT/'generic.v'),
                designSha256=bench.sha(OUT/'design.json'),proofs=7)


def simulate(cc,sim,env,gate,board):
    label=('generic' if gate else 'rtl')+('-board' if board else '-core')
    top='board_tb' if board else 'packed_tb'
    with TemporaryDirectory(prefix='packed-sim-') as folder:
        path=Path(folder)
        stage_files(path)
        if not board:
            shutil.copyfile(OUT/'stim.bin',path/'stim.bin')
        source=['packed.sv','board.sv']
        if gate:
            shutil.copyfile(OUT/'generic.v',path/'generic.v')
            source=['generic.v']
        bench.run([cc,'-g2012','-s',top,'-o','sim.vvp',*source,top+'.sv'],path,env)
        log=bench.run([sim,'sim.vvp'],path,env).stdout
        (OUT/(label+'.log')).write_bytes(log)
        tag='BOARD' if board else 'PACKED'
        lines=[s for s in log.decode().splitlines() if s.startswith(tag+' ')]
        assert len(lines)==1,log[-200:]
        summary=list(map(int,lines[0].split()[1:]))
        print(label,summary,flush=True)
        if board:
            ticks,n,edges,trailing=summary
            expected=(HERE/'expected.bin').read_bytes()
            latencies=sum(struct.unpack_from('>H',expected,16*i+12)[0] for i in range(1,513))
            assert ticks==1010000 and n==8208 and trailing==ticks-(9+513*1920+512*2+latencies)
            trace=[int(x) for x in (path/'edges.txt').read_bytes().splitlines()]
            assert len(trace)==edges
            return dict(ticks=ticks,bytes=n,edges=edges,trailing=trailing),trace
        assert len(summary)==2
        return dict(zip(['cycles','outputs'],summary))


def expected_edges(data):
    # Header and each response occupy 1920 ticks with a variable gap.
    assert len(data)==8208
    assert struct.unpack_from('>8s4H',data)==(b'PL20P001',512,8,8193,64)
    state=1
    result=[]
    t=9
    for block in range(513):
        if block:
            t+=2+struct.unpack_from('>H',data,16*block+12)[0]
        for byte in data[block*16:block*16+16]:
            for bit in [0,*[(byte>>i)&1 for i in range(8)],1]:
                if state!=bit:
                    result.append(t)
                    state=bit
                t+=12
    return result


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--iv-root',type=Path,required=True)
    parser.add_argument('--yosys',required=True)
    parser.add_argument('--nextpnr',required=True)
    parser.add_argument('--icepack',required=True)
    parser.add_argument('--pnr-root',type=Path,required=True)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    OUT.mkdir(exist_ok=True,parents=True)
    bench.OUT=OUT
    sources=hash_sources()
    bench.run([sys.executable,'-B','packed/decimal_check.py'],ROOT)
    bench.run(['node','packed/generate.mjs','--check'],ROOT)
    reference=json.loads(bench.run(['node','packed/vectors.mjs'],ROOT).stdout)
    print('reference',reference,flush=True)
    assert reference['sha256']==bench.sha(OUT/'stim.bin')
    ys=bench.resolve(args.yosys)
    pnr=bench.resolve(args.nextpnr)
    pack=bench.resolve(args.icepack)
    tools=dict(yosys=bench.tool_version([ys,'-V'],ROOT),
               nextpnr=bench.tool_version([pnr,'--version'],ROOT,{**os.environ,'PYTHONPATH':str(args.pnr_root.resolve())}))
    with TemporaryDirectory(prefix='packed-iv-') as home,ThreadPoolExecutor(max_workers=4) as pool:
        cc,sim,env=bench.copy_iverilog(args.iv_root.resolve(),Path(home)/'iv')
        tools['iverilog']=bench.tool_version([cc,'-V'],ROOT,env)
        rtl=pool.submit(simulate,cc,sim,env,False,False)
        uart=pool.submit(simulate,cc,sim,env,False,True)
        synthesis=compile_circuit(ys)
        gates=pool.submit(simulate,cc,sim,env,True,False)
        net_uart=pool.submit(simulate,cc,sim,env,True,True)
        routes=[]
        for seed in [1,2,3]:
            result=bench.route_one(pnr,pack,args.pnr_root.resolve(),seed)
            print('route',seed,result['achievedMHz'],flush=True)
            routes.append({k:v for k,v in result.items() if k!='runtimeSeconds'})
        core=rtl.result()
        gate=gates.result()
        board,edges=uart.result()
        board_net,edges_net=net_uart.result()
        assert core==gate and board==board_net
        assert core=={key:reference[key] for key in core}
        predicted=expected_edges((HERE/'expected.bin').read_bytes())
        assert edges==edges_net==predicted
        raw=struct.pack('<'+'I'*len(edges),*edges)
        summary=dict(schema=1,sources=sources,tools=tools,reference=reference,synthesis=synthesis,
                     rtl=core,generic=gate,board=board,boardNetlist=board_net,routes=routes,
                     edgesSha256=sha256(raw).hexdigest())
    if sources!=hash_sources():
        raise RuntimeError('Source changed during run')
    if args.write:
        SUMMARY.write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8',newline='\n')
        TRACE.write_bytes(gzip.compress(raw,mtime=0))
    else:
        saved=json.loads(SUMMARY.read_bytes())
        for k in ['sources','reference','rtl','generic','board','boardNetlist','edgesSha256']:
            assert saved[k]==summary[k],k
        assert raw==gzip.decompress(TRACE.read_bytes())
    print('verified',len(edges),'TX edges',flush=True)


if __name__=='__main__':
    main()
