"""Run a deterministic, clock-by-clock comparison with Icarus Verilog."""
from pathlib import Path
import argparse
import json
import os
import random
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def vectors(file, readout=False):
    rng = random.Random(20)
    cycles = valid_samples = frames = physical_samples = 0
    run = 0
    fired = False
    limit = 1

    def tick(reset=0, arm=0, hold=1, valid=0, code=0):
        nonlocal cycles, valid_samples, run, fired, limit
        if reset or arm:
            run, fired = 0, False
            limit = 1 if reset else hold
        elif valid:
            valid_samples += 1
            run = min(run+1,limit) if code >= 1536 else 0
            fired = fired or run >= limit
        print(reset,arm,hold-1,valid,code,run,int(fired),file=file)
        cycles += 1

    tick(reset=1,arm=1,hold=16,valid=1,code=8191)
    tick(valid=1,code=1536)
    for hold in range(1,17):
        tick(arm=1,hold=hold,valid=1,code=8191)
        # Invalid cycles pause the streak. Configuration changes outside arm are ignored.
        for code in [0,1535]+[1536]*(hold-1)+[1535]+[1537]*(hold+3)+[0,8191]:
            tick(hold=1,code=0)
            tick(hold=17-hold,valid=1,code=code)
        tick(reset=1,valid=1,code=1536)

    cmd = ['node','validation/samples.mjs']
    if readout:
        cmd.append('--readout')
    stream = subprocess.check_output(cmd, cwd=ROOT)
    for line in stream.splitlines():
        frame = json.loads(line)
        frames += 1
        tick(arm=1,hold=frame['hold'])
        for code, expected_count, expected_alarm in frame['samples']:
            if rng.randrange(4)==0:
                tick(hold=16,code=rng.randrange(8192))
            tick(valid=1,code=code,hold=16)
            if (run,int(fired)) != (expected_count,expected_alarm):
                raise ValueError('Browser and Python models disagree')
            physical_samples += 1
    if frames != (640 if readout else 2 * 186 * 16):
        raise ValueError('Incomplete trajectory set')
    for _ in range(4096):
        tick(reset=int(rng.randrange(97)==0),arm=int(rng.randrange(31)==0),
             hold=rng.randrange(1,17),valid=rng.randrange(2),code=rng.randrange(8192))
    return dict(frames=frames,trajectorySamples=physical_samples,cycles=cycles,valid=valid_samples)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--bin',type=Path,help='Icarus bin directory, or use PATH')
    parser.add_argument('--netlist',type=Path,help='also simulate a generic Verilog netlist with the same ports')
    parser.add_argument('--readout',action='store_true',help='replay the 32-phase SciPy comparison cases')
    args=parser.parse_args()
    commands=[]
    for tool in ['iverilog','vvp']:
        found=shutil.which(tool,path=str(args.bin.resolve()) if args.bin else None)
        if not found:
            raise SystemExit('Missing '+tool)
        commands.append(str(Path(found).resolve()))
    # The compiler's VPI plug-ins load the DLLs next to the binary on Windows.
    env = os.environ.copy()
    if args.bin:
        env['PATH'] = str(args.bin.resolve()) + os.pathsep + os.environ.get('PATH','')
    with tempfile.TemporaryDirectory() as temp:
        stage=Path(temp)
        with (stage/'trace.txt').open('w', encoding='ascii', newline='\n') as file:
            stats=vectors(file,args.readout)
        shutil.copyfile(ROOT/'rtl/tb.sv',stage/'tb.sv')
        sources=[ROOT/'rtl/cap_trip.sv']
        if args.netlist:
            sources.append(args.netlist)
        for source in sources:
            shutil.copyfile(source,stage/'dut.sv')
            subprocess.run([commands[0],'-g2012','-s','tb','-o','sim.vvp','dut.sv','tb.sv'],cwd=stage,check=True,env=env)
            output=subprocess.check_output([commands[1],'sim.vvp'],cwd=stage,text=True,env=env)
            expected='cycles={cycles} valid={valid} mismatches=0'.format(**stats)
            if output.splitlines()[0]!=expected:
                raise ValueError(output[:256])
        print(json.dumps(dict(**stats,implementations=len(sources),mismatches=0),indent=2))


if __name__=='__main__':
    main()
