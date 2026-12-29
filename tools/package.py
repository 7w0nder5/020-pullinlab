"""Create a self-contained source and demo ZIP from the listed files only."""
import argparse
from hashlib import sha256
import io
import json
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
LIST = ROOT / 'tools' / 'distribution.txt'
GENERATED = {'PullInLab.html', 'START.txt', 'SHA256SUMS'}
START = """020 · PullInLab
解压后用 Microsoft Edge 打开 PullInLab.html，无需联网或安装依赖。
点“载入参数”可选择 examples 中的 JSON。README.md 介绍实验，NEXT.md 记录续做位置。
在“模型说明”里选“学习路线”，可按问题顺序浏览 46 个实验区。
按 Ctrl + K，点“练习”，输入 04C 后回车。调整采样偏移，再点“核对”。
默认只打开当前区。用箭头切区，浏览器前进或后退可重访。窄屏点“调参”。
点“外部波形”导入 CSV 或试用合成样表。点“报告”下载 PNG 或独立 HTML。见 docs/measurement.md 与 docs/report.md。
动态器件与电路采用仿真。第 15–19 区使用文献静态实测值、梁模型与实验设计。来源和许可见 docs/beam.md。
打开 docs/uniform.html 比较严格等间隔输入与事件传输，详见 fpga/uniform/README.md。
另开 docs/rate.html，在工况 23248 上检验时钟取整与附加延迟，详见 fpga/rate/README.md。
源码、复算脚本和验证记录都在本目录。

Extract the package, open PullInLab.html in Microsoft Edge and select EN.
Choose Model, then Study routes to follow a question across the 46 sections.
Use the arrows to switch sections and Tune to adjust settings on a small screen.
Open CSV overlay to import data or try the synthetic sample. Report saves PNG and standalone HTML.
See docs/measurement.en.md and docs/report.en.md.
Press Ctrl + K, choose Exercises, type 04C and press Enter. Vary the offset and click Check.
See README.en.md for the experiments and commands. Device dynamics and circuits are simulated.
Sections 15–19 cover published static measurements, beam models and experimental design.
See docs/beam.en.md for attribution and license.
Open docs/uniform.html for the uniform external clock and event transport. See fpga/uniform/README.en.md.
Open docs/rate.html for clock rounding and added delay in case 23248. See fpga/rate/README.en.md.
SHA256SUMS lists all payload files except the manifest itself.
"""


def distribution_files(text=None):
    """Read one exact POSIX relative path per non-comment line."""
    if text is None:
        text = LIST.read_text(encoding='utf-8')
    files = []
    seen = set()
    for number, raw in enumerate(text.splitlines(), 1):
        name = raw.strip()
        if not name or name.startswith('#'):
            continue
        path = PurePosixPath(name)
        if (name != path.as_posix() or path.is_absolute() or
                PureWindowsPath(name).is_absolute() or '\\' in name or
                any(part in ('', '.', '..') for part in path.parts)):
            raise ValueError(f'Invalid distribution path on line {number}: {raw!r}')
        if name in GENERATED:
            raise ValueError(f'Reserved generated path on line {number}: {name}')
        if name in seen:
            raise ValueError(f'Duplicate distribution path on line {number}: {name}')
        seen.add(name)
        files.append(name)
    if not files:
        raise ValueError('Distribution list is empty')
    if 'tools/distribution.txt' not in seen:
        raise ValueError('Distribution list must include tools/distribution.txt')
    return files


def make_zip():
    subprocess.run(['node', 'tools/build.mjs', '--check'], cwd=ROOT, check=True)
    files = distribution_files()
    missing = [name for name in files if not (ROOT / name).is_file()]
    if missing:
        raise FileNotFoundError('Missing distribution files: ' + ', '.join(missing))
    data = {name: (ROOT / name).read_bytes() for name in files}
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
