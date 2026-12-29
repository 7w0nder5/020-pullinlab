"""Offline RTL, generic netlist, control proofs and iCE40 placement for the dual decoder."""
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
HERE=ROOT/'decoder'
OUT=ROOT/'out/decoder'
sys.path.insert(0,str(ROOT))
from fpga import bench
from decoder.reference import reference

FILES=('decoder.sv','properties.sv','proof.ys','board.sv','decoder_tb.sv','board_tb.sv',
       'short.hex','long.hex','floor.hex','expected.bin','generation.json','generate.mjs',
       'reference.py','check.py')
DEPENDENCIES=tuple('decoder/'+f for f in FILES)+(
    'fpga/icebreaker.pcf','fpga/bench.py','src/decoder.mjs','src/dual.mjs','src/meter.mjs')
SUMMARY=ROOT/'validation/decoder.json'
TRACE=ROOT/'validation/decoder-edges.gz'


def stage_files(path):
    for name in FILES:
        shutil.copyfile(HERE/name,path/name)


def hash_sources():
    return {name:bench.sha(ROOT/name) for name in DEPENDENCIES}


def compile_circuit(yosys):
    with TemporaryDirectory(prefix='dec-build-') as folder:
        path=Path(folder)
        stage_files(path)
        proof=bench.run([yosys,'-s','proof.ys'],path).stdout
        (OUT/'proof.log').write_bytes(proof)
        if proof.count(b'SAT proof finished - no model found: SUCCESS!')!=4:
            raise RuntimeError('Expected four proof results')
        generic='read_verilog -sv decoder.sv board.sv; hierarchy -top decoder_board; proc; opt; memory_dff; memory_collect; opt; write_verilog -noattr generic.v'
        synth='read_verilog -sv decoder.sv board.sv; synth_ice40 -top decoder_board -json design.json'
        log=bench.run([yosys,'-p',generic],path).stdout
        log+=bench.run([yosys,'-p',synth],path).stdout
        (OUT/'synth.log').write_bytes(log)
        for f in ['generic.v','design.json']:
            shutil.copyfile(path/f,OUT/f)
    design=json.loads((OUT/'design.json').read_bytes())
    counts=Counter(c['type'] for c in design['modules']['decoder_board']['cells'].values())
    print('synthesis',dict(counts),flush=True)
    return dict(cells=dict(counts),genericSha256=bench.sha(OUT/'generic.v'),
                designSha256=bench.sha(OUT/'design.json'),proofs=4)


def simulate(cc,sim,env,gate,board):
    label=('generic' if gate else 'rtl')+('-board' if board else '-core')
    top='board_tb' if board else 'decoder_tb'
    with TemporaryDirectory(prefix='dec-sim-') as folder:
        path=Path(folder)
        stage_files(path)
        source=['decoder.sv','board.sv']
        if gate:
            shutil.copyfile(OUT/'generic.v',path/'generic.v')
            source=['generic.v']
        bench.run([cc,'-g2012','-s',top,'-o','sim.vvp',*source,top+'.sv'],path,env)
        log=bench.run([sim,'sim.vvp'],path,env).stdout
        (OUT/(label+'.log')).write_bytes(log)
        tag='BOARD' if board else 'DECODER'
        lines=[s for s in log.decode().splitlines() if s.startswith(tag+' ')]
        assert len(lines)==1,log[-200:]
        summary=list(map(int,lines[0].split()[1:]))
        print(label,summary,flush=True)
        if board:
            ticks,n,edges,trailing=summary
            assert ticks==5400000 and n==29096 and trailing>=1000
            trace=[int(x) for x in (path/'edges.txt').read_bytes().splitlines()]
            assert len(trace)==edges
            return dict(ticks=ticks,bytes=n,edges=edges,trailing=trailing),trace
        assert summary==[1763376,341184,3636,7792,7379,322377,6,57428]
        return dict(zip(['cycles','requests','accepted','shortRange','longRange','inconsistent','tail','stalls'],summary))


def expected_edges(data):
    # The reset initializes eight clocks. Each 8-byte word then takes 960.
    # While the UART is busy the next response waits in HOLD.
    state=1
    result=[]
    def word(start,block):
        nonlocal state
        t=start
        for byte in block:
            for bit in [0,*[(byte>>i)&1 for i in range(8)],1]:
                if state!=bit:
                    result.append(t)
                    state=bit
                t+=12
    word(9,data[:8])
    response=969
    offset=8
    for x in range(625,1026):
        for y in range(1023,1836):
            if offset<len(data) and struct.unpack_from('>HH',data,offset)==(x,y):
                word(response+1,data[offset:offset+8])
                offset+=8
                response+=961
            else:
                response+=5
    assert offset==len(data) and response<5400000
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
    bench.run(['node','decoder/generate.mjs','--check'],ROOT)
    ys=bench.resolve(args.yosys)
    pnr=bench.resolve(args.nextpnr)
    pack=bench.resolve(args.icepack)
    tools=dict(yosys=bench.tool_version([ys,'-V'],ROOT),
               nextpnr=bench.tool_version([pnr,'--version'],ROOT,{**os.environ,'PYTHONPATH':str(args.pnr_root.resolve())}))
    with TemporaryDirectory(prefix='dec-iv-') as home,ThreadPoolExecutor(max_workers=4) as pool:
        cc,sim,env=bench.copy_iverilog(args.iv_root.resolve(),Path(home)/'iv')
        tools['iverilog']=bench.tool_version([cc,'-V'],ROOT,env)
        rtl=pool.submit(simulate,cc,sim,env,False,False)
        uart=pool.submit(simulate,cc,sim,env,False,True)
        exact=pool.submit(reference)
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
        predicted=expected_edges((HERE/'expected.bin').read_bytes())
        assert edges==edges_net==predicted
        raw=struct.pack('<'+'I'*len(edges),*edges)
        summary=dict(schema=1,sources=sources,tools=tools,reference=exact.result(),synthesis=synthesis,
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
