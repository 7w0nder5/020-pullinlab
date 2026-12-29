"""Reproduce every receive and parser output pulse with the unmodified RTL bench."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from link import run as bench

GOLD=ROOT/'validation/link-pulses.gz'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--iv-root',required=True,type=Path)
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    expected=bench.EXPECTED.read_bytes()
    edges,_=bench.read_capture(expected)
    scenarios=bench.make_scenarios(expected)
    (ROOT/'out').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='pulse-') as tools, TemporaryDirectory(dir=ROOT/'out') as folder:
        compiler,sim,env=bench.prepare_icarus(args.iv_root,Path(tools))
        target=Path(folder).relative_to(ROOT).as_posix()
        program=target+'/test.vvp'
        bench.run([compiler,'-g2012','-s','link_pulses','-o',program,*bench.RTL_SOURCES,
                   'validation/link_pulses.sv'],env=env)

        def trace(name):
            s=scenarios[name]
            base=target+'/'+name
            pulses=base+'.txt'
            data=base+'.hex'
            command=[sim,program,'+PULSES='+pulses]
            if name=='captured':
                observed=base+'.edges'
                (ROOT/data).write_bytes(''.join(f'{t:08x}\n' for t in edges).encode())
                command.extend(['+EDGES='+data,'+OBSERVED='+observed,f'+EDGE_COUNT={len(edges)}',
                                f'+TICKS={bench.CAPTURE_TICKS}'])
            else:
                bench.write_hex(ROOT/data,s['data'])
                command.extend(['+STREAM='+data,f"+LENGTH={len(s['data'])}",f"+STOP_FAULT={s['stopFault']}",
                                f"+GAP_AFTER={s['gapAfter']}",f"+START_GLITCH_BEFORE={s['startGlitchBefore']}"])
            log,seconds=bench.run(command,env=env)
            if name=='captured':
                bench.verify_observed(edges,[int(i) for i in (ROOT/observed).read_bytes().splitlines()])
            received=bench.parse_log(log)
            bench.verify_scenario(name,s,received,bench.validate_protocol(expected))
            output=(ROOT/pulses).read_text('ascii').encode()
            print(name,len(output.splitlines()),bench.digest(output),round(seconds,2),flush=True)
            return (name+'\n').encode()+output

        with ThreadPoolExecutor(max_workers=2) as pool:
            data=b''.join(pool.map(trace,scenarios))
    print('Complete',len(data),bench.digest(data))
    if args.write:
        GOLD.write_bytes(gzip.compress(data,mtime=0))
    elif gzip.decompress(GOLD.read_bytes())!=data:
        raise ValueError('Pulse timing differs from the stored record')


if __name__=='__main__':
    main()
