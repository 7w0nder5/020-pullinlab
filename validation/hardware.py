"""Check the two induction obligations and run RTL + generic netlist regression."""
from pathlib import Path
from collections import Counter
import argparse
import json
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--yosys', default='yosys', help='Yosys or YoWASP Yosys executable')
    parser.add_argument('--bin',type=Path,help='optional Icarus Verilog bin directory')
    args = parser.parse_args()
    tool = shutil.which(args.yosys)
    if not tool:
        raise SystemExit('Yosys is required for hardware verification')
    tool = str(Path(tool).resolve())
    out = ROOT / 'out'
    out.mkdir(exist_ok=True)
    for task in ['prove','synth','ice40']:
        proc = subprocess.run([tool,'-s','rtl/'+task+'.ys'],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        (out/(task+'.log')).write_bytes(proc.stdout)
        if proc.returncode != 0:
            raise SystemExit('Yosys failed. See out/'+task+'.log')
        if task=='prove' and proc.stdout.count(b'SAT proof finished - no model found: SUCCESS!')!=2:
            raise SystemExit('Check base and inductive proof results in out/prove.log')
    mapped = json.loads((out/'trip_ice40.json').read_bytes())['modules']['cap_trip']
    cells = dict(Counter(item['type'] for item in mapped['cells'].values()))
    cmd=[sys.executable,'-B','validation/rtl.py','--netlist','out/trip_netlist.v']
    if args.bin:
        cmd.extend(['--bin',str(args.bin.resolve())])
    result = json.loads(subprocess.check_output(cmd,cwd=ROOT))
    record = json.loads((ROOT/'validation/hardware.json').read_bytes())
    if any(record[key]!=value for key,value in result.items()):
        raise SystemExit('Trace counts differ from the published regression')
    print(json.dumps(dict(**result,ice40=cells,induction='passed'),indent=2))
    if cells!=record['ice40']:
        print('Resource counts differ from the recorded synthesis. Check the tool version.',file=sys.stderr)


if __name__=='__main__':
    main()
