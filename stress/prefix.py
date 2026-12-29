"""Run the four shortened, paired CSV replays with contiguous hardware clocks."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import csv
import io
import json
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from fpga import bench

SOURCES = ['rtl/threshold_trip.sv', 'rtl/cutoff_controller.sv', 'stress/prefix_tb.sv',
           'stress/prefix.py', 'fpga/bench.py', 'src/prefix.mjs', 'tools/prefix.mjs',
           'src/endurance.mjs', 'tools/endurance-files.mjs', 'src/stress.mjs',
           'src/witness.mjs', 'stress/evidence.mjs', 'stress/main.json', 'stress/control.json']
FIELDS = [('reset', 1), ('arm', 1), ('valid', 1), ('hold_minus_one', 4),
          ('threshold', 13), ('sample', 13), ('delay_ticks', 9),
          ('run_length', 5), ('alarm', 1), ('first_trip', 1), ('first_index', 8),
          ('overflow', 1), ('cut_active', 1)]


def encode(raw, choices):
    rows = csv.DictReader(io.StringIO(raw.decode('ascii')))
    data = bytearray()
    for profile in ('main', 'control'):
        base = 0 if profile == 'main' else 1 << 63
        for choice in choices:
            offset = choice['offset']
            for tick in range(choice['length']):
                row = next(rows)
                assert row['profile'] == profile and int(row['offset']) == offset
                assert int(row['tick']) == tick
                assert int(row['counter']) == base + offset * 2048 + tick
                value, shift = 0, 0
                for name, width in FIELDS:
                    x = int(row[name])
                    assert 0 <= x < (1 << width)
                    value |= x << shift
                    shift += width
                assert shift == 59
                value |= int(tick == 0) << 59
                data.extend(value.to_bytes(8, 'big'))
    assert next(rows, None) is None
    return bytes(data)


def vectors():
    for flags in ([], ['--differences'], ['--wait'], ['--wait', '--differences']):
        cmd = ['node', 'tools/prefix.mjs', *flags]
        plan = json.loads(bench.run(cmd, ROOT).stdout)
        raw = bench.run([*cmd, '--csv'], ROOT).stdout
        data = encode(raw, plan['choices'])
        assert len(data) == plan['cost'] * 16
        yield data, dict(flags=flags, csv=sha256(raw).hexdigest(), edges=len(data) // 8,
                         starts=len(plan['choices']) * 2, binary=sha256(data).hexdigest())


def replay(sim, path, env, target, data, case, reason=None):
    (path / 'prefix.bin').write_bytes(data)
    size = case['edges']
    run = bench.run([sim, target, '+size=' + str(size)], path, env, allow_failure=True)
    if reason:
        assert run.returncode != 0 and reason in run.stdout, run.stdout
    else:
        marker = f"PREFIX {size} {case['starts']}".encode()
        assert run.returncode == 0 and run.stdout.splitlines().count(marker) == 1, run.stdout


def main():
    if not __debug__:
        raise SystemExit('Verification requires Python assertions')
    p = ArgumentParser(description=__doc__)
    p.add_argument('--iv-root', type=Path, help='Windows Icarus installation to stage. Otherwise use iverilog and vvp on PATH.')
    p.add_argument('--yosys', default='yosys', help='Yosys or YoWASP Yosys executable')
    p.add_argument('--write', action='store_true')
    args = p.parse_args()
    ys = bench.resolve(args.yosys)
    reports = [json.loads((ROOT / 'stress' / (run + '.json')).read_bytes()) for run in ('main', 'control')]
    hashes = {s: bench.sha(ROOT / s) for s in SOURCES}
    streams = list(vectors())
    with TemporaryDirectory(prefix='pullinlab-prefix-') as folder:
        path = Path(folder)
        if args.iv_root:
            cc, sim, env = bench.copy_iverilog(args.iv_root.resolve(), path / 'iv')
        else:
            cc, sim, env = bench.resolve('iverilog'), bench.resolve('vvp'), None
        rtl = ['threshold_trip.sv', 'cutoff_controller.sv']
        for name in rtl:
            shutil.copyfile(ROOT / 'rtl' / name, path / name)
        shutil.copyfile(ROOT / 'stress/prefix_tb.sv', path / 'prefix_tb.sv')
        script = 'read_verilog threshold_trip.sv cutoff_controller.sv; synth -flatten -top cutoff_controller; write_verilog -noattr generic.v'
        bench.run([ys, '-p', script], path)
        net = bench.sha(path / 'generic.v')
        if args.write:
            assert all(report['genericSha256'] == net for report in reports)
        runs = {}
        for target, files in [('rtl', rtl), ('generic', ['generic.v'])]:
            bench.run([cc, '-g2012', '-s', 'prefix_tb', '-o', target, *files, 'prefix_tb.sv'], path, env)
            for data, case in streams:
                replay(sim, path, env, target, data, case)
            data, case = streams[-1]
            wrong = bytearray(data)
            wrong[7] ^= 1
            replay(sim, path, env, target, wrong, case, b'missing start reset at 0')
            for bit in [0, 5, 6, 7, 15, 16]:
                wrong = bytearray(data)
                absolute = 42 + bit
                wrong[-1 - absolute // 8] ^= 1 << (absolute % 8)
                reason = f"bad output at {case['edges'] - 1} ".encode()
                replay(sim, path, env, target, wrong, case, reason)
            replay(sim, path, env, target, data[:-1], case, b'bad length')
            runs[target] = dict(edges=sum(c['edges'] for _, c in streams), negativeChecks=8)
        result = dict(schema=1, sources=hashes, genericSha256=net,
                      iverilog=bench.tool_version([cc, '-V'], path, env),
                      yosys=bench.tool_version([ys, '-V'], path), cases=[c for _, c in streams], runs=runs)
    assert hashes == {s: bench.sha(ROOT / s) for s in SOURCES}
    dest = ROOT / 'stress/prefix.json'
    if args.write:
        dest.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8', newline='\n')
    else:
        saved = json.loads(dest.read_bytes())
        for key in ['schema', 'sources', 'cases', 'runs']:
            assert saved[key] == result[key], key
    print('Four plans checked', runs)


if __name__ == '__main__':
    main()
