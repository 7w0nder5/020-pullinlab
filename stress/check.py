"""Sample completed controller blocks and replay every selected physical tick."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import gzip
import json
import shutil
import sys

ROOT=Path(__file__).resolve().parents[1]
HERE=ROOT/'stress'
sys.path.insert(0,str(ROOT))
from fpga import bench

SOURCES=['rtl/threshold_trip.sv','rtl/cutoff_controller.sv','endurance/controller_endurance.cpp',
    'src/witness.mjs','src/stress.mjs','fpga/bench.py','stress/archive.mjs',
    'stress/evidence.mjs','stress/vectors.mjs','stress/replay_tb.sv','stress/check.py']

def simulate(cc,sim,env,out,generic):
    label='generic' if generic else 'rtl'
    with TemporaryDirectory(prefix='stress-iv-') as root:
        path=Path(root)
        files=['threshold_trip.sv','cutoff_controller.sv']
        if generic:
            files=['generic.v']
            shutil.copyfile(out/'generic.v',path/'generic.v')
        else:
            for name in files:
                shutil.copyfile(ROOT/'rtl'/name,path/name)
        shutil.copyfile(HERE/'replay_tb.sv',path/'replay_tb.sv')
        shutil.copyfile(out/'stim.bin',path/'stim.bin')
        bench.run([cc,'-g2012','-s','replay_tb','-o','dut.vvp',*files,'replay_tb.sv'],path,env)
        raw=bench.run([sim,'dut.vvp'],path,env).stdout
        (out/(label+'.log')).write_bytes(raw)
        line,=[x for x in raw.decode().splitlines() if x.startswith('REPLAY ')]
        ticks,alarms,trips,cuts=map(int,line.split()[1:])
        data=(path/'out.bin').read_bytes()
        assert len(data)==ticks*3
        info=dict(ticks=ticks,alarms=alarms,trips=trips,cuts=cuts,outputs=sha256(data).hexdigest())
        print(label,info,flush=True)
        return info,data

def synthesize(yosys,out):
    with TemporaryDirectory(prefix='stress-ys-') as folder:
        path=Path(folder)
        for name in ['threshold_trip.sv','cutoff_controller.sv']:
            shutil.copyfile(ROOT/'rtl'/name,path/name)
        script='read_verilog threshold_trip.sv cutoff_controller.sv; synth -flatten -top cutoff_controller; write_verilog -noattr generic.v'
        (out/'yosys.log').write_bytes(bench.run([yosys,'-p',script],path).stdout)
        shutil.copyfile(path/'generic.v',out/'generic.v')

def compare_cpp(profile,program,cases):
    for case in cases:
        stats=json.loads(bench.run([program,'replay','--profile',profile,'--block',case['block']],ROOT).stdout)
        assert stats==case['stats'],case['block']
    print('C++ replay',len(cases),flush=True)
    return len(cases)

def main():
    p=ArgumentParser(description=__doc__)
    p.add_argument('profile',choices=['control','main'])
    p.add_argument('--iv-root',type=Path,required=True)
    p.add_argument('--yosys',required=True)
    p.add_argument('--program',type=Path,default=ROOT/'endurance/controller_endurance.exe')
    p.add_argument('--write',action='store_true')
    args=p.parse_args()
    name=args.profile
    out=ROOT/'out/stress'/name
    out.mkdir(exist_ok=True,parents=True)
    program=args.program.resolve()
    ys=bench.resolve(args.yosys)
    report=HERE/(name+'.json')
    trace=HERE/(name+'-rtl.gz')
    archive='stress/'+name+'.gz'
    build=json.loads(gzip.decompress((ROOT/archive).read_bytes()))['build']
    def sources():
        return {s:bench.sha(ROOT/s) for s in [*SOURCES,archive]}
    hashes=sources()
    vectors=json.loads(bench.run(['node','stress/vectors.mjs',name],ROOT).stdout)
    cases=vectors.pop('cases')
    assert vectors['inputs']==bench.sha(out/'stim.bin')
    assert len(cases)==vectors['blocks']
    print('generated',vectors,flush=True)
    with TemporaryDirectory(prefix='stress-tools-') as root,ThreadPoolExecutor(max_workers=3) as pool:
        cc,sim,env=bench.copy_iverilog(args.iv_root.resolve(),Path(root)/'iv')
        versions=dict(yosys=bench.tool_version([ys,'-V'],ROOT),iverilog=bench.tool_version([cc,'-V'],ROOT,env))
        cpp=pool.submit(compare_cpp,name,program,cases)
        rtl=pool.submit(simulate,cc,sim,env,out,False)
        synthesize(ys,out)
        net=pool.submit(simulate,cc,sim,env,out,True)
        rtl_summary,raw=rtl.result()
        gate_summary,other=net.result()
        assert raw==other and rtl_summary==gate_summary
        assert all(vectors[key]==v for key,v in rtl_summary.items())
        assert cpp.result()==vectors['blocks']
    assert hashes==sources()
    summary=dict(schema=1,sources=hashes,versions=versions,program=bench.sha(program),
        genericSha256=bench.sha(out/'generic.v'),vectors=vectors,rtl=rtl_summary,generic=gate_summary)
    if args.write:
        assert summary['program']==build['executableSha256']
        report.write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8',newline='\n')
        trace.write_bytes(gzip.compress(raw,mtime=0))
    else:
        saved=json.loads(report.read_bytes())
        for k in ['sources','vectors','rtl','generic']:
            assert saved[k]==summary[k],k
        assert gzip.decompress(trace.read_bytes())==raw
    print('verified',name,vectors['ticks'],'edges per implementation',flush=True)

if __name__=='__main__':
    main()
