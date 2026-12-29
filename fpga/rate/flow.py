"""Offline 12 MHz input -> 54 MHz domain -> 128 model steps per 135 clocks."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import bench

ROOT = bench.ROOT
OUT = ROOT / 'out/rate'
INPUTS = ['rtl/threshold_trip.sv', 'rtl/cutoff_controller.sv', 'fpga/icebreaker.pcf',
          'fpga/bench.py', 'fpga/generate.mjs', *('fpga/' + p for p in bench.GENERATED),
          *('fpga/rate/' + p for p in ('rate_board.sv', 'rate_engine.sv', 'rate_uart_tb.sv',
                                      'rate_engine_tb.sv', 'flow.py'))]
UART = 'uart bytes=81928 frames=5120 clocks_per_bit=54 mismatches=0'
STEPS = 'frames=5120 steps=2583040 pauses=140800 samples=80720 peak128=64 mismatches=0'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def stage(directory):
    for name in INPUTS:
        if name.endswith(('.sv', '.vh', '.hex', '.bin')):
            shutil.copyfile(ROOT / name, directory / Path(name).name)


def simulate(args, mode):
    with tempfile.TemporaryDirectory(prefix='rate-sim-') as tmp:
        path = Path(tmp) / 'work'
        path.mkdir()
        stage(path)
        env = os.environ.copy()
        if args.iv_root:
            compiler, runtime, env = bench.copy_iverilog(args.iv_root, Path(tmp) / 'iv')
        else:
            compiler, runtime = bench.resolve('iverilog'), bench.resolve('vvp')
        top = 'rate_engine_tb' if mode == 'ticks' else 'rate_uart_tb'
        files = ['threshold_trip.sv', 'cutoff_controller.sv', 'rate_engine.sv', 'rate_board.sv']
        if mode == 'net':
            shutil.copyfile(OUT / 'digital.v', path / 'digital.v')
            files = ['digital.v']
        bench.run([compiler, '-g2012', '-s', top, '-o', 'run.vvp', *files, top + '.sv'], path, env)
        log = bench.run([runtime, 'run.vvp'], path, env).stdout
        (OUT / (mode + '.log')).write_bytes(log)
        result = log.decode('utf8').splitlines()[0]
        require(result == (STEPS if mode == 'ticks' else UART), result)
        print(mode, result, flush=True)
        return result


def synthesize(args, env):
    with tempfile.TemporaryDirectory(prefix='rate-synth-') as tmp:
        path = Path(tmp)
        stage(path)
        commands = {
            'digital.v': 'read_verilog -sv rate_engine.sv rate_board.sv; hierarchy -top rate_system; '
                         'proc; opt; memory_dff; memory_collect; opt; write_verilog -noattr digital.v',
            'design.json': 'read_verilog -sv threshold_trip.sv rate_engine.sv rate_board.sv; '
                           'synth_ice40 -top rate_board -json design.json',
        }
        for artifact, script in commands.items():
            log = bench.run([args.yosys, '-p', script], path, env).stdout
            (OUT / (artifact + '.log')).write_bytes(log)
            shutil.copyfile(path / artifact, OUT / artifact)


def route(args, seed, env):
    with tempfile.TemporaryDirectory(prefix='rate-route-') as tmp:
        path = Path(tmp)
        shutil.copyfile(OUT / 'design.json', path / 'design.json')
        # Constrain the oscillator explicitly. nextpnr propagates through the PLL.
        pcf = (ROOT / 'fpga/icebreaker.pcf').read_bytes() + b'\nset_frequency CLK 12\n'
        (path / 'board.pcf').write_bytes(pcf)
        log = bench.run([args.nextpnr, '--up5k', '--package', 'sg48', '--pcf', 'board.pcf',
                         '--json', 'design.json', '--asc', 'rate.asc', '--freq', '54',
                         '--seed', seed, '--report', 'rate.json'], path, env).stdout
        report = json.loads((path / 'rate.json').read_bytes())
        require(len(report['fmax']) == 1, 'Expected one constrained PLL domain')
        clock, timing = next(iter(report['fmax'].items()))
        require(54 <= timing['constraint'] < 54.1 and timing['achieved'] >= timing['constraint'],
                f'Seed {seed} failed timing: {timing}')
        require(report['utilization']['ICESTORM_PLL']['used'] == 1, 'Missing PLL')
        bench.run([args.icepack, 'rate.asc', 'rate.bin'], path, env)
        (OUT / f'route{seed}.log').write_bytes(log)
        for ext in ('asc', 'bin', 'json'):
            shutil.copyfile(path / ('rate.' + ext), OUT / f'route{seed}.{ext}')
        print('seed', seed, clock, timing, flush=True)
        return dict(seed=seed, clock=clock, constraintMHz=timing['constraint'],
                    achievedMHz=timing['achieved'], utilization=report['utilization'],
                    bitstreamBytes=(path / 'rate.bin').stat().st_size)


def build(args):
    sources = {name: bench.sha(ROOT / name) for name in INPUTS}
    for name in ('yosys', 'nextpnr', 'icepack'):
        setattr(args, name, bench.resolve(getattr(args, name)))
    env = os.environ.copy()
    env.setdefault('YOWASP_CACHE_DIR', str(OUT / 'cache'))
    synthesize(args, env)
    yosys = bench.tool_version([args.yosys, '-V'], ROOT, env)
    if args.pnr_root:
        env['PYTHONPATH'] = str(args.pnr_root.resolve())
    routes = [route(args, seed, env) for seed in (1, 2, 3)]
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(lambda mode: simulate(args, mode), ('ticks', 'rtl', 'net')))
    require(sources == {name: bench.sha(ROOT / name) for name in INPUTS}, 'Sources changed during build')
    files = ['design.json', 'digital.v', 'ticks.log', 'rtl.log', 'net.log']
    files += [f'route{i}.{ext}' for i in (1, 2, 3) for ext in ('asc', 'bin', 'json', 'log')]
    evidence = dict(board='iCEBreaker v1.0e', device='iCE40UP5K-SG48', physicalBoardTested=False,
                    externalSamplingTested=False, pllAnalogTested=False, windowOnly=True,
                    inputMHz=12, pllMHz=54, steps=128, clocks=135, stepsPerSecond=51200000,
                    maxPhaseErrorClocks=0.5, uartBaud=1000000, uartClocksPerBit=54,
                    engine=results[0], rtl=results[1], genericNetlist=results[2],
                    routes=routes, sourcesSha256=sources,
                    tools=dict(yosys=yosys, nextpnr=bench.tool_version([args.nextpnr,'--version'], ROOT, env)),
                    artifactsSha256={f: bench.sha(OUT / f) for f in files})
    (HERE / 'results.json').write_text(json.dumps(evidence, indent=2)+'\n', encoding='utf-8', newline='\n')


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('ticks', 'rtl', 'net', 'all'))
    parser.add_argument('--iv-root', type=Path)
    parser.add_argument('--yosys', default='yosys')
    parser.add_argument('--nextpnr', default='nextpnr-ice40')
    parser.add_argument('--icepack', default='icepack')
    parser.add_argument('--pnr-root', type=Path)
    parser.add_argument('--jobs', type=int, choices=(1,2,3), default=1)
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    bench.generation_check()
    if args.mode == 'all':
        build(args)
    else:
        simulate(args, args.mode)


if __name__ == '__main__':
    main()
