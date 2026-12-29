"""Decode the embedded archive independently and compare every raw block.

Requires NumPy 2 or newer for bitwise_count. The standard offline archive
and the JavaScript audit have no NumPy dependency.
"""
import argparse
import gzip
from itertools import combinations
from pathlib import Path
import struct

import numpy as np

from population import BLOCKS, SIZE, WORDS, ROOT, digest, load, read_block, save

HERE = Path(__file__).resolve().parent
PACKED = HERE / 'atlas.gz'
REPORT = HERE / 'atlas.json'
N = SIZE * BLOCKS
DELAYS = (0, 16, 32, 64)
LOADS = (0, 4, 16, 64)
SOURCES = ('src/atlas.mjs', 'tools/atlas-pack.mjs', 'validation/atlas.py')


def require(value, message):
    if not value:
        raise ValueError(message)


def decode():
    header = 8 + 4 * (WORDS + 1)
    with gzip.open(PACKED, 'rb') as stream:
        payload = stream.read(header + 8*N*WORDS + 1)
    require(payload[:8] == b'PL20MAP1', 'Bad archive tag')
    pos = struct.unpack_from('<86I', payload, 8)
    require(pos[0] == 0 and len(payload) == header + 8*pos[-1], 'Bad directory')
    values, runs = np.frombuffer(payload, dtype='<u4', offset=header).reshape(2, -1)
    matrix = np.empty((N, WORDS), dtype='<u4')
    for j in range(WORDS):
        a, b = pos[j:j+2]
        require(a < b <= len(values) and runs[a:b].min() and runs[a:b].sum() == N, 'Bad run length')
        require(not np.any(values[a:b-1] == values[a+1:b]), 'Non-canonical data')
        column = np.repeat(values[a:b], runs[a:b].astype(np.intp))
        matrix[:, j] = column.reshape(32, 32, 256).transpose(0, 2, 1).ravel()
    return matrix


def count(bits):
    return int(np.bitwise_count(bits).sum())


def first(bits):
    paths = np.flatnonzero(bits)
    if not len(paths):
        return None
    path = int(paths[0])
    mask = int(bits[path])
    return dict(id=path, phase=(mask & -mask).bit_length()-1)


def analyze(matrix):
    hit = matrix[:, 0]
    require(hit.max() <= 1, 'Open state outside {0,1}')
    open_mask = np.where(hit, np.uint32(0xffffffff), np.uint32(0))
    scores, pairs = [], []
    for rule in range(4):
        alarm = matrix[:, 1+rule]
        for d, delay in enumerate(DELAYS):
            cut = matrix[:, 5+4*rule+d]
            require(not (cut & ~alarm).any(), 'Action without a trip')
            for l, load in enumerate(LOADS):
                mask = matrix[:, 21+16*rule+4*d+l]
                require(not ((mask ^ open_mask) & ~cut).any(), 'Motion changed without a switch')
                scores.append(dict(rule=rule, delay=delay, load=load, alarm=count(alarm),
                                   cut=count(cut), stopped=count(mask), after=count(mask & cut),
                                   induced=count(mask & ~open_mask), averted=count(~mask & open_mask)))
    for a,b in combinations(range(4),2):
        for l, load in enumerate(LOADS):
            for d, delay in enumerate(DELAYS):
                x,y = (matrix[:, 21+16*r+4*d+l] for r in (a,b))
                left, right = x & ~y, ~x & y
                pairs.append(dict(left=a,right=b,delay=delay,load=load,paths=N,total=N*32,
                    both=count(x & y),neither=count(~(x | y)),leftOnly=count(left),rightOnly=count(right),
                    leftPaths=int(np.count_nonzero(left)),rightPaths=int(np.count_nonzero(right)),
                    mixedPaths=int(np.count_nonzero((left != 0) & (right != 0))),
                    firstLeft=first(left),firstRight=first(right)))
    unique = np.unique(matrix)
    changes = np.bitwise_count(unique ^ ((unique << 1) | (unique >> 31)))
    return dict(openStops=int(hit.sum()), uniqueWords=len(unique),
                maxCircularEdges=int(changes.max()), scores=scores, pairs=pairs)


def check_source(directory, matrix):
    schema = load(directory / 'schema.json')
    require(schema['format'] in ('PullInLab/population/1','PullInLab/population-reference/1'),
            'Unknown source type')
    require([schema[k] for k in ['words','size','total']] == [WORDS,SIZE,BLOCKS], 'Layout mismatch')
    for path, value in schema['sourceSha256'].items():
        require(digest((ROOT / path).read_bytes()) == value, 'Source changed '+path)
    for i, rows in enumerate(matrix.reshape(BLOCKS, SIZE, WORDS)):
        if rows.tobytes() != read_block(directory, i):
            raise ValueError(f'Different block {i} in {directory}')
    return schema


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, action='append', default=[])
    p.add_argument('--write', action='store_true')
    args = p.parse_args()
    matrix = decode()
    schemas = [check_source(d, matrix) for d in args.source]
    summary = dict(format='PullInLab/atlas/1', records=N, words=N*WORDS,
                   archiveSha256=digest(PACKED.read_bytes()), rawSha256=digest(matrix.tobytes()),
                   sourcesSha256={name:digest((ROOT / name).read_bytes()) for name in SOURCES},
                   blocks=[digest(b.tobytes()) for b in matrix.reshape(BLOCKS, SIZE, WORDS)],
                   **analyze(matrix))
    if args.write:
        keys = [(s['format'],s['resolution']) for s in schemas]
        require(len(set(keys)) == len(keys), 'Repeated run')
        require(('PullInLab/population/1',1024) in keys and ('PullInLab/population-reference/1',2048) in keys,
                'Provide independent CPU and JavaScript streams')
        save(REPORT, dict(schemas=schemas, **summary))
    else:
        saved = load(REPORT)
        archived = saved.pop('schemas')
        require(saved == summary, 'Stale atlas report')
        for schema in schemas:
            require(schema in archived, 'Additional stream matches but has not been archived')
    print(summary['rawSha256'], len(schemas), 'raw streams verified, 64 control settings and 96 pairs')


if __name__ == '__main__':
    main()

