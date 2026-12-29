"""Place, route and verify both external-clock targets, without board access."""
import argparse
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import bench
import packets

ROOT = bench.ROOT
OUT = ROOT / 'out/uniform'
MODES = ('live', 'sweep')
SOURCES = ['fpga/bench.py', 'fpga/generate.mjs', *('fpga/' + f for f in bench.GENERATED),
           *('fpga/uniform/' + f for f in ('board.sv', 'stream.sv', 'live.pcf', 'sweep.pcf',
                                           'build.py', 'packets.py', 'stream_tb.sv'))]


def stage(d):
    for name in bench.GENERATED:
        shutil.copyfile(HERE.parent / name, d / name)
    for name in ('stream.sv','board.sv'):
        shutil.copyfile(HERE / name, d / name)


def implement(args, mode):
    env = os.environ.copy()
    if args.pnr_root:
        env['PYTHONPATH'] = str(args.pnr_root.resolve())
    dest = OUT / mode
    dest.mkdir(exist_ok=True)
    routes = []
    with tempfile.TemporaryDirectory(prefix='uniform-') as temp:
        d = Path(temp)
        stage(d)
        shutil.copyfile(HERE / (mode+'.pcf'), d/'board.pcf')
        commands = {
            'design.json': f'read_verilog -sv stream.sv board.sv; synth_ice40 -top {mode}_board -json design.json',
            'core.v': f'read_verilog -sv stream.sv; hierarchy -top {mode}_core; proc; opt; memory_dff; memory_collect; opt; write_verilog -noattr core.v',
        }
        for name, script in commands.items():
            log = bench.run([args.yosys,'-p',script],d,env).stdout
            (dest/(name+'.log')).write_bytes(log)
            shutil.copyfile(d/name, dest/name)
        for seed in (1,2,3):
            result = bench.run([args.nextpnr,'--up5k','--package','sg48','--pcf','board.pcf',
                                '--json','design.json','--asc','board.asc','--freq','51.2',
                                '--seed',seed,'--report','report.json'],d,env,allow_failure=True)
            tag = 'seed'+str(seed)
            (dest/(tag+'.log')).write_bytes(result.stdout)
            if result.returncode:
                raise RuntimeError(result.stdout.decode('utf8','replace')[-1900:])
            report = json.loads((d/'report.json').read_bytes())
            timing, = report['fmax'].values()
            util = report['utilization']
            print(mode,seed,timing,util['ICESTORM_LC']['used'],flush=True)
            if not (51.19 <= timing['constraint'] <= 51.22 and timing['achieved'] >= 51.2
                    and timing['achieved'] >= timing['constraint'] and util['ICESTORM_PLL']['used']==0):
                raise ValueError('External clock timing check failed')
            bench.run([args.icepack,'board.asc','board.bin'],d,env)
            for src,ext in [('report.json','json'),('board.asc','asc'),('board.bin','bin')]:
                shutil.copyfile(d/src,dest/(tag+'.'+ext))
            routes.append(dict(seed=seed, timing=timing, utilization=util))
    return routes


def simulate(args, mode, net):
    dest = OUT / mode
    dest.mkdir(exist_ok=True)
    label = 'net' if net else 'rtl'
    with tempfile.TemporaryDirectory(prefix='uniform-iv-') as temp:
        d = Path(temp)/'sim'
        d.mkdir()
        stage(d)
        if args.iv_root:
            iv,vvp,env = bench.copy_iverilog(args.iv_root,Path(temp)/'tools')
        else:
            iv,vvp,env = bench.resolve('iverilog'),bench.resolve('vvp'),os.environ.copy()
        shutil.copyfile(HERE/'stream_tb.sv',d/'stream_tb.sv')
        if net: shutil.copyfile(dest/'core.v',d/'core.v')
        extra = []
        if mode=='live':
            inputs,reference = packets.live_vectors()
            (d/'live.hex').write_bytes(''.join(f'{v:04x}\n' for v in inputs).encode())
            extra = ['-DLIVE']
            expected = 'frames=512 edges=262144 bytes=2048 clocks_per_packet=342 min_idle=170 overruns=0 mismatches=0'
        else:
            reference = packets.reference_sweep()
            expected = 'frames=5120 edges=2583040 bytes=20480 clocks_per_packet=342 min_idle=30 overruns=0 mismatches=0'
        (d/'reference.bin').write_bytes(reference)
        bench.run([iv,'-g2012',*extra,'-s','stream_tb','-o','run.vvp',
                   'core.v' if net else 'stream.sv','stream_tb.sv'],d,env)
        log = bench.run([vvp,'run.vvp'],d,env).stdout
        wire = (d/'wire.bin').read_bytes()
        if wire!=reference or log.decode().splitlines()[0]!=expected:
            raise ValueError((mode,label,log,len(wire)))
        if mode=='sweep' and packets.expand_sweep(wire)!=(HERE.parent/'expected.bin').read_bytes():
            raise ValueError('Decoded sweep differs from PL20v001 reference')
        (dest/(label+'.bin')).write_bytes(wire)
        (dest/(label+'.log')).write_bytes(log)
        print(mode,label,expected,flush=True)
        return expected


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['route','rtl','all'])
    parser.add_argument('--iv-root',type=Path)
    parser.add_argument('--pnr-root',type=Path)
    parser.add_argument('--yosys',default='yosys')
    parser.add_argument('--nextpnr',default='nextpnr-ice40')
    parser.add_argument('--icepack',default='icepack')
    parser.add_argument('--target',choices=MODES)
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True,parents=True)
    if args.action=='all' and args.target:
        parser.error('Full builds require both targets')
    sources = {p: bench.sha(ROOT/p) for p in SOURCES}
    results = {mode:{} for mode in MODES}
    if args.action=='all': bench.generation_check()
    if args.action!='rtl':
        for name in ['yosys','nextpnr','icepack']:
            setattr(args,name,bench.resolve(getattr(args,name)))
        for mode in MODES:
            if not args.target or mode==args.target:
                results[mode]['routes'] = implement(args,mode)
    if args.action!='route':
        with ThreadPoolExecutor(4) as pool:
            tasks = {(mode,'net' if net else 'rtl'):pool.submit(simulate,args,mode,net)
                     for mode in MODES if not args.target or args.target==mode
                     for net in ([False,True] if args.action=='all' else [False])}
            for (mode,label),future in tasks.items():
                results[mode][label]=future.result()
    if args.action=='all':
        if sources!={p:bench.sha(ROOT/p) for p in SOURCES}:
            raise RuntimeError('Sources changed during build')
        files=['design.json','core.v','rtl.bin','net.bin','rtl.log','net.log']
        files.extend(f'seed{i}.{ext}' for i in (1,2,3) for ext in ('asc','bin','json','log'))
        tools = {}
        for name,flag in [('yosys','-V'),('nextpnr','--version')]:
            env = os.environ.copy()
            if args.pnr_root and name=='nextpnr':
                env['PYTHONPATH'] = str(args.pnr_root.resolve())
            tools[name] = bench.run([getattr(args,name),flag],ROOT,env).stdout.decode().strip().splitlines()[0]
        evidence = dict(board='iCEBreaker v1.0e',device='iCE40UP5K-SG48',externalClockHz=51200000,
                        periodFs=19531250,physicalBoardTested=False,analogAdcTested=False,
                        ioTimingVerified=False,nominalBaud=6000000,results=results,
                        tools=tools,
                        sourcesSha256=sources,
                        artifactsSha256={m+'/'+f:bench.sha(OUT/m/f) for m in MODES for f in files})
        (HERE/'results.json').write_bytes((json.dumps(evidence,indent=2)+'\n').encode())


if __name__=='__main__':
    main()
