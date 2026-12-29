"""Build the independent C++ solver and compare phase masks block by block."""
import argparse
import gzip
import json
import os
import shutil
import struct
import subprocess
import tempfile
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'validation/population.cpp'
BLOCKS, SIZE, WORDS = 1024, 256, 85
LENGTH = SIZE * WORDS * 4
FLAGS = ['-std=c++17', '-O3', '-Wall', '-Wextra', '-Wpedantic', '-ffp-contract=off']


def digest(blob):
    return sha256(blob).hexdigest()


def utc():
    return datetime.now(timezone.utc).isoformat()


def store_file(path, payload):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        stream.write(payload)
    os.replace(stream.name, path)


def save(path, value):
    store_file(path, (json.dumps(value, indent=2) + '\n').encode('utf-8'))


def load(path):
    return json.loads(path.read_bytes())


def read_block(folder, i):
    stem = folder / f'{i:04d}'
    info = load(stem.with_suffix('.json'))
    with gzip.open(stem.with_suffix('.bin.gz'), 'rb') as stream:
        raw = stream.read(LENGTH + 1)
    if len(raw) != LENGTH or info['first'] != i * SIZE or info['sha256'] != digest(raw):
        raise ValueError(f'Inconsistent block {i} in {folder}')
    return raw


def generate(args):
    compiler = shutil.which(args.compiler)
    if not compiler:
        raise FileNotFoundError('Pass --compiler with a C++17 compiler')
    version = subprocess.check_output([compiler, '--version']).decode().splitlines()[0]
    schema = dict(format='PullInLab/population-reference/1', resolution=args.resolution,
                  total=BLOCKS, size=SIZE, words=WORDS, compiler=version, flags=FLAGS,
                  sourceSha256={str(p.relative_to(ROOT).as_posix()): digest(p.read_bytes())
                                for p in [SOURCE, Path(__file__).resolve()]})
    args.out.mkdir(parents=True, exist_ok=True)
    manifest = args.out / 'schema.json'
    if manifest.exists():
        if schema != load(manifest):
            raise ValueError('Reference inputs changed. Use a new output directory.')
    else:
        save(manifest, schema)
    with tempfile.TemporaryDirectory(prefix='pullin-pop-') as d:
        binary = Path(d) / ('reference.exe' if os.name == 'nt' else 'reference')
        subprocess.run([compiler, *FLAGS, str(SOURCE), '-o', str(binary)], check=True)
        for i in range(args.start, args.start + args.count):
            stem = args.out / f'{i:04d}'
            meta = stem.with_suffix('.json')
            if meta.exists():
                read_block(args.out, i)
                continue
            before = utc()
            t = perf_counter()
            raw = subprocess.check_output([str(binary), str(i*SIZE), str(SIZE), str(args.resolution)])
            if len(raw) != LENGTH:
                raise ValueError(f'Incomplete output for block {i}')
            item = dict(first=i*SIZE, before=before, after=utc(), ms=(perf_counter()-t)*1000,
                        sha256=digest(raw))
            store_file(stem.with_suffix('.bin.gz'), gzip.compress(raw, mtime=0))
            save(meta, item)
            if i == args.start or (i+1) % 64 == 0:
                print(i, item, flush=True)


def compare(args):
    dirs = [args.normal, args.refined, args.reference]
    schemas = [load(folder / 'schema.json') for folder in dirs]
    for idx, schema in enumerate(schemas):
        if (schema['total'], schema['size'], schema['words']) != (BLOCKS, SIZE, WORDS):
            raise ValueError('Unexpected block layout')
        expected = 'PullInLab/population-reference/1' if idx == 2 else 'PullInLab/population/1'
        if schema['format'] != expected:
            raise ValueError('Unexpected source type')
        for path, expected_hash in schema['sourceSha256'].items():
            if digest((ROOT / path).read_bytes()) != expected_hash:
                raise ValueError('Stale population input ' + path)
    if [s['resolution'] for s in schemas[:2]] != [1024, 2048]:
        raise ValueError('Expected 1024 and 2048 step production runs')
    history = [sha256() for _ in dirs]
    mismatches = []
    blocks = []
    for i in range(args.start, args.start+args.count):
        triple = [read_block(folder, i) for folder in dirs]
        for h, raw in zip(history, triple):
            h.update(raw)
        blocks.append([digest(raw) for raw in triple])
        if triple[0] == triple[1] == triple[2]:
            continue
        streams = [struct.iter_unpack('<I', raw) for raw in triple]
        for offset, entries in enumerate(zip(*streams)):
            a,b,c = (v[0] for v in entries)
            if a != b or b != c:
                row,word = divmod(offset, WORDS)
                mismatches.append(dict(id=i*SIZE+row, word=word, values=[a,b,c]))
    report = dict(schemas=schemas, start=args.start, count=args.count, records=SIZE*args.count,
                  words=SIZE*args.count*WORDS, sha256=[h.hexdigest() for h in history],
                  blocks=blocks, differences=mismatches)
    if args.report:
        save(args.report, report)
    print(json.dumps({k:v for k,v in report.items() if k not in ('blocks','schemas','differences')}))
    print('different words', len(mismatches), mismatches[:5])
    if mismatches:
        raise SystemExit(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_subparsers(dest='action', required=True)
    build = group.add_parser('generate')
    build.add_argument('--compiler', default='g++')
    build.add_argument('--resolution', type=int, choices=(1024, 2048, 4096), default=2048)
    build.add_argument('--out', type=Path, required=True)
    check = group.add_parser('compare')
    for key in ('normal','refined','reference'):
        check.add_argument('--'+key, type=Path, required=True)
    check.add_argument('--report', type=Path)
    for command in (build,check):
        command.add_argument('--start', type=int, default=0)
        command.add_argument('--count', type=int)
    args = parser.parse_args()
    if args.count is None:
        args.count = BLOCKS-args.start
    if not 0 <= args.start < args.start+args.count <= BLOCKS:
        parser.error('Invalid block range')
    (generate if args.action == 'generate' else compare)(args)


if __name__ == '__main__':
    main()

