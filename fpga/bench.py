"""Purely offline FPGA generation, simulation, synthesis, routing and audit."""
import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
HERE=ROOT/'fpga'
OUT=ROOT/'out'/'fpga'
ROM_NAMES=('case_000000009.hex','case_000000171.hex','case_000000173.hex','case_000023248.hex')
GENERATED=(*ROM_NAMES,'generated.vh','generation.json','expected.bin')
RTL=('rtl/threshold_trip.sv','rtl/cutoff_controller.sv','fpga/experiment.sv','fpga/board.sv')
FPGA_SOURCES=('fpga/generate.mjs','fpga/icebreaker.pcf','fpga/experiment.sv','fpga/board.sv',
              'fpga/board_tb.sv','fpga/bench.py','fpga/test_bench.py','fpga/README.md',*('fpga/'+x for x in GENERATED))
SEEDS=(1,2,3)

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()

def resolve(value):
    path=Path(value)
    if path.is_file(): return path.resolve()
    found=shutil.which(value)
    if not found: raise FileNotFoundError(f'executable not found: {value}')
    return Path(found).resolve()

def run(command,cwd,env=None,allow_failure=False):
    result=subprocess.run([str(x) for x in command],cwd=cwd,env=env,
                          stdout=subprocess.PIPE,stderr=subprocess.STDOUT,check=False)
    if result.returncode and not allow_failure:
        text=result.stdout.decode('utf8','replace')
        raise RuntimeError(f'command failed ({result.returncode}): {command!r}\n{text[-8000:]}')
    return result

def copy_iverilog(source,destination):
    shutil.copytree(source/'bin',destination/'bin')
    shutil.copytree(source/'lib'/'ivl',destination/'lib'/'ivl')
    env=os.environ.copy()
    env['PATH']=str(destination/'bin')+os.pathsep+env.get('PATH','')
    return destination/'bin'/'iverilog.exe',destination/'bin'/'vvp.exe',env

def copy_design(stage):
    for relative in RTL:
        shutil.copyfile(ROOT/relative,stage/Path(relative).name)
    for name in GENERATED:
        shutil.copyfile(HERE/name,stage/name)

def generation_check():
    result=run(['node','fpga/generate.mjs','--check','fpga'],ROOT)
    return json.loads(result.stdout)

def simulation(iv_root,netlist=None):
    started=time.perf_counter()
    with tempfile.TemporaryDirectory(prefix='pullinlab-fpga-') as name:
        temp=Path(name)
        compiler,runtime,env=copy_iverilog(iv_root,temp/'iv')
        stage=temp/'work';stage.mkdir()
        for item in (*GENERATED,'board_tb.sv'):
            shutil.copyfile(HERE/item,stage/item)
        if netlist is None:
            for relative in RTL:
                shutil.copyfile(ROOT/relative,stage/Path(relative).name)
            sources=['threshold_trip.sv','cutoff_controller.sv','experiment.sv','board.sv','board_tb.sv']
            label='rtl'
        else:
            shutil.copyfile(netlist,stage/'netlist.v')
            sources=['netlist.v','board_tb.sv']
            label='generic-netlist'
        compiled=run([compiler,'-g2012','-s','board_tb','-o','replay.vvp',*sources],stage,env)
        executed=run([runtime,'replay.vvp'],stage,env)
        output=(compiled.stdout+executed.stdout).decode('utf8','replace')
        expected='bytes=81928 frames=5120 field_errors=0 mismatches=0'
        if expected not in output: raise ValueError(f'{label} replay did not finish cleanly: {output[-4000:]}')
        OUT.mkdir(parents=True,exist_ok=True)
        (OUT/f'{label}.log').write_text(output,encoding='utf8',newline='\n')
        return {'bytes':81928,'frames':5120,'fieldErrors':0,'mismatches':0,
                'runtimeSeconds':time.perf_counter()-started,'log':f'out/fpga/{label}.log'}

def synthesize(yosys):
    started=time.perf_counter()
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='pullinlab-fpga-') as name:
        stage=Path(name);copy_design(stage)
        files='threshold_trip.sv cutoff_controller.sv experiment.sv board.sv'
        generic=f'read_verilog -sv {files}; hierarchy -top board; proc; opt; memory_dff; memory_collect; opt; write_verilog -noattr netlist.v'
        first=run([yosys,'-p',generic],stage)
        ice=f'read_verilog -sv {files}; synth_ice40 -top board -json design.json'
        second=run([yosys,'-p',ice],stage)
        shutil.copyfile(stage/'netlist.v',OUT/'netlist.v')
        shutil.copyfile(stage/'design.json',OUT/'design.json')
        (OUT/'synthesis.log').write_bytes(first.stdout+second.stdout)
    design=json.loads((OUT/'design.json').read_bytes())
    types=Counter(cell['type'] for cell in design['modules']['board']['cells'].values())
    return {'runtimeSeconds':time.perf_counter()-started,'cells':dict(sorted(types.items())),
            'netlistSha256':sha(OUT/'netlist.v'),'designSha256':sha(OUT/'design.json')}

def route_one(nextpnr,icepack,pnr_root,seed):
    started=time.perf_counter()
    with tempfile.TemporaryDirectory(prefix='pullinlab-fpga-') as name:
        stage=Path(name)
        shutil.copyfile(OUT/'design.json',stage/'design.json')
        shutil.copyfile(HERE/'icebreaker.pcf',stage/'icebreaker.pcf')
        cache=stage/'cache';cache.mkdir()
        env=os.environ.copy();env['PYTHONPATH']=str(pnr_root);env['YOWASP_CACHE_DIR']=str(cache)
        placed=run([nextpnr,'--up5k','--package','sg48','--pcf','icebreaker.pcf',
                    '--json','design.json','--asc','design.asc','--freq','12','--seed',str(seed),
                    '--report','route.json'],stage,env)
        packed=run([icepack,'design.asc','design.bin'],stage,env)
        for source,suffix in (('design.asc','asc'),('design.bin','bin'),('route.json','json')):
            shutil.copyfile(stage/source,OUT/f'seed-{seed}.{suffix}')
        (OUT/f'seed-{seed}.log').write_bytes(placed.stdout+packed.stdout)
    report=json.loads((OUT/f'seed-{seed}.json').read_bytes())
    clocks=list(report.get('fmax',{}).values())
    if len(clocks)!=1 or clocks[0].get('constraint')!=12 or clocks[0].get('achieved',0)<12:
        raise ValueError(f'seed {seed} did not meet the single 12 MHz constraint')
    return {'seed':seed,'constraintMHz':clocks[0]['constraint'],'achievedMHz':clocks[0]['achieved'],
            'utilization':report.get('utilization',{}),'runtimeSeconds':time.perf_counter()-started,
            'reportSha256':sha(OUT/f'seed-{seed}.json'),'ascSha256':sha(OUT/f'seed-{seed}.asc'),
            'bitstreamBytes':(OUT/f'seed-{seed}.bin').stat().st_size,
            'bitstreamSha256':sha(OUT/f'seed-{seed}.bin')}

def tool_version(command,cwd,env=None):
    result=run(command,cwd,env,allow_failure=True)
    lines=[line.strip() for line in result.stdout.decode('utf8','replace').splitlines() if line.strip()]
    return lines[0] if lines else 'no version text'

def write_implementation(yosys,iv_root,nextpnr,icepack,pnr_root,results,started):
    env=os.environ.copy();env['PYTHONPATH']=str(pnr_root)
    generation=json.loads((HERE/'generation.json').read_bytes())
    artifacts=['netlist.v','design.json','rtl.log','generic-netlist.log','synthesis.log']
    for seed in SEEDS:artifacts.extend((f'seed-{seed}.asc',f'seed-{seed}.bin',f'seed-{seed}.json',f'seed-{seed}.log'))
    document={
      'schema':'pullinlab-fpga-implementation-v1',
      'target':{'board':'iCEBreaker v1.0e','device':'iCE40UP5K-SG48','clockMHz':12,
                'pcf':'fpga/icebreaker.pcf','pins':{'CLK':35,'TX':9}},
      'offlineOnly':True,'physicalBoardTested':False,'serialOrUsbAccessed':False,
      'generation':generation,
      'uart':{'baud':1000000,'format':'8N1','header':'PL20v001','frameCount':5120,
              'recordBytes':16,'streamBytes':81928,'clockTicksPerBit':12},
      'commands':{
        'generate':'node fpga/generate.mjs --check fpga',
        'rtl':'python -B fpga/bench.py rtl --iv-root <Icarus-root>',
        'synth':'python -B fpga/bench.py synth --yosys <yosys>',
        'gates':'python -B fpga/bench.py gates --iv-root <Icarus-root>',
        'route':'python -B fpga/bench.py route --nextpnr <nextpnr> --icepack <icepack> --pnr-root <YoWASP-package-root>',
        'audit':'python -B fpga/test_bench.py'},
      'sourcesSha256':{name:sha(ROOT/name) for name in FPGA_SOURCES if (ROOT/name).is_file()}|
                      {name:sha(ROOT/name) for name in RTL},
      'artifactsSha256':{f'out/fpga/{name}':sha(OUT/name) for name in artifacts},
      'results':results,
      'tools':{'python':platform.python_version(),'node':tool_version(['node','--version'],ROOT),
        'yosys':tool_version([yosys,'-V'],ROOT),'iverilog':tool_version([iv_root/'bin'/'iverilog.exe','-V'],ROOT),
        'nextpnr':tool_version([nextpnr,'--version'],ROOT,env),
        'icepackPackage':'yowasp-nextpnr-ice40 0.11.1.0.post826'},
      'generatedAtUtc':datetime.now(timezone.utc).isoformat().replace('+00:00','Z'),
      'runtimeSeconds':time.perf_counter()-started,
      'limitations':[
        'The complete flow is digital and offline. No board, serial port, USB device, programmer or external switch was accessed.',
        'The 12 MHz clock is a digital replay scale. It does not satisfy or validate the physical 100 kHz x 512 sampling clock.',
        'Placement timing is static digital timing only. Power, analog front end, metastability, clock tolerance, UART signal integrity and external switch dynamics are not validated.',
        'The checked constraints cover only CLK 35 and TX 9 on the stated iCEBreaker revision. They do not expose cut_active on a physical pin.'
      ]}
    (HERE/'implementation.json').write_text(json.dumps(document,indent=2)+'\n',encoding='utf8',newline='\n')
    return document

def parse_args():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command',choices=('generate','rtl','synth','gates','route','all','audit'))
    parser.add_argument('--yosys',default='yosys')
    parser.add_argument('--iv-root',type=Path)
    parser.add_argument('--nextpnr',default='yowasp-nextpnr-ice40')
    parser.add_argument('--icepack',default='yowasp-icepack')
    parser.add_argument('--pnr-root',type=Path)
    return parser.parse_args()

def main():
    args=parse_args();OUT.mkdir(parents=True,exist_ok=True)
    if args.command=='generate':generation_check();print('FPGA generation matches');return
    if args.command=='audit':
        result=run([sys.executable,'-B','fpga/test_bench.py'],ROOT)
        print(result.stdout.decode('utf8','strict').strip());return
    if args.command in ('rtl','gates','all'):
        if args.iv_root is None:raise ValueError('--iv-root is required')
        args.iv_root=args.iv_root.resolve()
    if args.command in ('synth','all'):args.yosys=resolve(args.yosys)
    if args.command in ('route','all'):
        if args.pnr_root is None:raise ValueError('--pnr-root is required')
        args.pnr_root=args.pnr_root.resolve();args.nextpnr=resolve(args.nextpnr);args.icepack=resolve(args.icepack)
    if args.command=='rtl':print(json.dumps(simulation(args.iv_root)));return
    if args.command=='synth':print(json.dumps(synthesize(args.yosys)));return
    if args.command=='gates':print(json.dumps(simulation(args.iv_root,OUT/'netlist.v')));return
    if args.command=='route':
        print(json.dumps([route_one(args.nextpnr,args.icepack,args.pnr_root,s) for s in SEEDS]));return
    started=time.perf_counter();generation_check()
    results={'rtl':simulation(args.iv_root),'synthesis':synthesize(args.yosys)}
    results['genericNetlist']=simulation(args.iv_root,OUT/'netlist.v')
    results['routes']=[route_one(args.nextpnr,args.icepack,args.pnr_root,s) for s in SEEDS]
    document=write_implementation(args.yosys,args.iv_root,args.nextpnr,args.icepack,args.pnr_root,results,started)
    result=run([sys.executable,'-B','fpga/test_bench.py'],ROOT)
    print(result.stdout.decode('utf8','strict').strip())
    print(json.dumps({'runtimeSeconds':document['runtimeSeconds'],'routes':results['routes']}))

if __name__=='__main__':
    try:main()
    except Exception as error:
        print(f'FPGA bench failed: {error}',file=sys.stderr)
        raise SystemExit(1)
