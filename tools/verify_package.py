"""Verify and rebuild a PullInLab offline ZIP in an isolated temporary directory."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import subprocess
import sys
import tempfile
from zipfile import BadZipFile, ZipFile

GENERATED = {'PullInLab.html', 'START.txt', 'SHA256SUMS'}
HASH_LINE = re.compile(r'([0-9a-f]{64})  (.+)')
ROOT = Path(__file__).resolve().parents[1]


def safe_relative(name):
    path = PurePosixPath(name)
    if (not name or name != path.as_posix() or path.is_absolute() or
            PureWindowsPath(name).is_absolute() or '\\' in name or
            any(part in ('', '.', '..') for part in path.parts)):
        raise ValueError(f'Unsafe archive path: {name!r}')
    return path


def parse_distribution(text):
    files = []
    seen = set()
    for number, raw in enumerate(text.splitlines(), 1):
        name = raw.strip()
        if not name or name.startswith('#'):
            continue
        safe_relative(name)
        if name in GENERATED:
            raise ValueError(f'Reserved generated path on line {number}: {name}')
        if name in seen:
            raise ValueError(f'Duplicate distribution path on line {number}: {name}')
        seen.add(name)
        files.append(name)
    if not files or 'tools/distribution.txt' not in seen:
        raise ValueError('Invalid distribution list')
    return files


def parse_hashes(text):
    records = {}
    for number, raw in enumerate(text.splitlines(), 1):
        match = HASH_LINE.fullmatch(raw)
        if not match:
            raise ValueError(f'Invalid SHA256SUMS line {number}: {raw!r}')
        digest, name = match.groups()
        safe_relative(name)
        if name in records:
            raise ValueError(f'Duplicate SHA256SUMS path on line {number}: {name}')
        records[name] = digest
    return records


def archive_payload(archive):
    infos = archive.infolist()
    if not infos:
        raise ValueError('Archive is empty')
    names = [info.filename for info in infos]
    if len(names) != len(set(names)):
        raise ValueError('Archive contains duplicate members')
    roots = set()
    payload = {}
    for info in infos:
        path = safe_relative(info.filename)
        if info.is_dir() or len(path.parts) < 2:
            raise ValueError(f'Unexpected archive member: {info.filename!r}')
        mode = info.external_attr >> 16
        if mode and (mode & 0o170000) not in (0, 0o100000):
            raise ValueError(f'Archive member is not a regular file: {info.filename!r}')
        roots.add(path.parts[0])
        relative = PurePosixPath(*path.parts[1:]).as_posix()
        if relative in payload:
            raise ValueError(f'Duplicate payload path: {relative}')
        payload[relative] = archive.read(info)
    if len(roots) != 1:
        raise ValueError('Archive must contain one top-level directory')
    root = roots.pop()
    if not re.fullmatch(r'PullInLab-[0-9]+\.[0-9]+\.[0-9]+', root):
        raise ValueError(f'Unexpected top-level directory: {root}')
    return root, payload


def verify_payload(root_name, payload):
    for required in ('tools/distribution.txt', 'PullInLab.html', 'START.txt', 'SHA256SUMS'):
        if required not in payload:
            raise ValueError(f'Missing required payload: {required}')
    distribution = parse_distribution(payload['tools/distribution.txt'].decode('utf-8'))
    expected = set(distribution) | GENERATED
    actual = set(payload)
    if actual != expected:
        missing = sorted(expected - actual)
        extra = sorted(actual - expected)
        raise ValueError(f'Payload mismatch; missing={missing}; extra={extra}')
    hashes = parse_hashes(payload['SHA256SUMS'].decode('ascii'))
    hash_expected = actual - {'SHA256SUMS'}
    if set(hashes) != hash_expected:
        missing = sorted(hash_expected - set(hashes))
        extra = sorted(set(hashes) - hash_expected)
        raise ValueError(f'SHA256SUMS mismatch; missing={missing}; extra={extra}')
    for name in sorted(hash_expected):
        digest = sha256(payload[name]).hexdigest()
        if digest != hashes[name]:
            raise ValueError(f'SHA-256 mismatch for {name}')
    if payload['PullInLab.html'] != payload['docs/index.html']:
        raise ValueError('PullInLab.html differs from docs/index.html')
    package = json.loads(payload['package.json'].decode('utf-8'))
    if root_name != 'PullInLab-' + package['version']:
        raise ValueError('Archive directory does not match package.json version')


def verify_trusted_source(payload):
    local_list = (ROOT / 'tools' / 'distribution.txt').read_bytes()
    if payload['tools/distribution.txt'] != local_list:
        raise ValueError('Archived distribution list differs from the trusted local source')
    distribution = parse_distribution(local_list.decode('utf-8'))
    for name in distribution:
        source = ROOT / name
        if not source.is_file():
            raise ValueError(f'Trusted source file is missing: {name}')
        if payload[name] != source.read_bytes():
            raise ValueError(f'Archived file differs from the trusted local source: {name}')


def materialize(root, payload):
    for name, body in payload.items():
        destination = root.joinpath(*PurePosixPath(name).parts)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(body)


def run_checked(command, cwd):
    result = subprocess.run(
        command, cwd=cwd, text=True, capture_output=True, check=False,
        encoding='utf-8', errors='strict',
        env={**os.environ, 'NO_COLOR': '1'},
    )
    if result.returncode:
        details = '\n'.join(part for part in (result.stdout.strip(), result.stderr.strip()) if part)
        raise RuntimeError(f'Command failed ({result.returncode}): {command!r}\n{details}')
    return result


def verify_archive(path):
    archive_bytes = path.read_bytes()
    with ZipFile(path) as archive:
        broken = archive.testzip()
        if broken:
            raise ValueError(f'Archive CRC failure: {broken}')
        root_name, payload = archive_payload(archive)
    verify_payload(root_name, payload)
    verify_trusted_source(payload)
    with tempfile.TemporaryDirectory(prefix='pullinlab-verify-') as temp_name:
        temp = Path(temp_name)
        extracted = temp / root_name
        extracted.mkdir()
        materialize(extracted, payload)
        tests = run_checked(['node', 'tools/run-tests.mjs'], extracted)
        archived_page = payload['docs/index.html']
        run_checked(['node', 'tools/build.mjs'], extracted)
        rebuilt_page = (extracted / 'docs' / 'index.html').read_bytes()
        if rebuilt_page != archived_page or rebuilt_page != payload['PullInLab.html']:
            raise ValueError('Rebuilt docs/index.html differs from the archived page')
        repack = temp / 'repack'
        run_checked([sys.executable, '-B', 'tools/package.py', str(repack)], extracted)
        outputs = list(repack.glob('*.zip'))
        if len(outputs) != 1:
            raise ValueError(f'Expected one rebuilt archive, found {len(outputs)}')
        if outputs[0].read_bytes() != archive_bytes:
            raise ValueError('Rebuilt archive differs byte-for-byte from the input archive')
    summary = re.search(r'(?m)^(?:#|ℹ)\s+pass\s+(\d+)\s*$', tests.stdout)
    passed = f'{summary.group(1)} tests passed' if summary else 'tests passed'
    return root_name, len(payload), sha256(archive_bytes).hexdigest(), passed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('archive', type=Path)
    args = parser.parse_args()
    if not args.archive.is_file():
        raise SystemExit(f'Archive not found: {args.archive}')
    try:
        root, count, digest, passed = verify_archive(args.archive.resolve())
    except (BadZipFile, UnicodeError, ValueError, RuntimeError, OSError) as error:
        raise SystemExit(f'Package verification failed: {error}') from error
    print(f'{root} · {count} files · {passed or "tests passed"} · {digest}')


if __name__ == '__main__':
    main()
