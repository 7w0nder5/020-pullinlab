"""Create a self-contained source and demo ZIP from the listed files only."""
import argparse
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
FILES = """
.gitattributes .gitignore NEXT.md README.md README.en.md package.json
docs/index.html docs/model.md docs/overview.png docs/grid.png
examples/step.json examples/miss-and-false-alarm.json
rtl/cap_trip.sv rtl/ice40.ys rtl/prove.ys rtl/reference.sv rtl/synth.ys rtl/tb.sv
src/lab.mjs tests/lab.test.mjs tests/study.test.mjs
tools/build.mjs tools/package.py tools/run.mjs tools/study.mjs
validation/browser.py validation/hardware.json validation/hardware.py
validation/independent.py validation/reference.json validation/rtl.py
validation/samples.mjs validation/study.json
web/app.js web/index.html web/plate.js web/plot.js web/session.js web/style.css
""".split()
START = """020 · PullInLab
解压后用 Microsoft Edge 打开 PullInLab.html，无需联网或安装依赖。
点“载入参数”可选择 examples 中的 JSON。README.md 介绍实验，NEXT.md 记录续做位置。
页面和电路结果均为仿真。源码、复算脚本和验证记录都在本目录。

Extract the package, open PullInLab.html in Microsoft Edge and select EN.
See README.en.md for the experiments and commands. All results are simulated.
SHA256SUMS lists all payload files except the manifest itself.
"""


def make_zip():
    subprocess.run(['node', 'tools/build.mjs', '--check'], cwd=ROOT, check=True)
    data = {name: (ROOT / name).read_bytes() for name in FILES}
    version = json.loads(data['package.json'])['version']
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError('Invalid version')
    folder = 'PullInLab-' + version
    data['PullInLab.html'] = data['docs/index.html']
    data['START.txt'] = START.encode('utf-8-sig')
    data['SHA256SUMS'] = ''.join(
        f'{sha256(body).hexdigest()}  {name}\n' for name, body in sorted(data.items())
    ).encode('ascii')
    buf = io.BytesIO()
    with ZipFile(buf, 'w') as archive:
        for name, body in sorted(data.items()):
            entry = ZipInfo(folder + '/' + name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, body, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(buf) as archive:
        if archive.testzip() or len(archive.namelist()) != len(data):
            raise ValueError('Archive integrity failure')
        for name, body in data.items():
            if archive.read(folder + '/' + name) != body:
                raise ValueError('Verification failed for ' + name)
    return folder + '-offline.zip', buf.getvalue()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path, nargs='?', default=ROOT / 'out')
    args = parser.parse_args()
    filename, payload = make_zip()
    args.directory.mkdir(exist_ok=True, parents=True)
    dest = args.directory / filename
    if dest.exists():
        if dest.read_bytes() != payload:
            raise SystemExit('A different archive exists. Choose a new output directory.')
    else:
        with dest.open('xb') as file:
            file.write(payload)
    print(sha256(dest.read_bytes()).hexdigest(), dest)


if __name__ == '__main__':
    main()
