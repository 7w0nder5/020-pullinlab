"""Replay section-07 alarm rules through threshold_trip and verify saved scores.

Portable check from the repository root:

    python -B validation/rules.py

On Windows, an explicit Icarus installation can be staged in an ASCII temporary
directory with ``--iv-root``.  ``--netlist`` adds a synthesized-netlist replay.
"""

from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
from time import perf_counter


ROOT = Path(__file__).resolve().parents[1]
RESULT = ROOT / "validation" / "rules.json"
OUT = ROOT / "out" / "rules-validation"
DEFAULT_RULES = ((1504, 1), (1696, 1))
LEAD_US = 0.625
PROFILE = 3
SOURCE_PATHS = (
    "rtl/threshold_trip.sv",
    "rtl/threshold_tb.sv",
    "src/lab.mjs",
    "src/readout.mjs",
    "src/paired.mjs",
    "src/design.mjs",
    "validation/design.json",
    "validation/rules.py",
    "validation/rules_vectors.mjs",
)


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


class Alarm:
    """Independent state model matching the public threshold_trip contract."""

    def __init__(self):
        self.limit = 1
        self.threshold = 1536
        self.accepted = 0
        self.run = 0
        self.alarm = 0
        self.first_trip = 0
        self.first_index = 0
        self.overflow = 0

    def tick(self, *, reset=0, arm=0, hold_minus_one=0, threshold=0,
             valid=0, sample=0):
        self.first_trip = 0
        if reset:
            self.limit = 1
            self.threshold = 1536
            self.accepted = self.run = self.alarm = 0
            self.first_index = self.overflow = 0
        elif arm:
            self.limit = hold_minus_one + 1
            self.threshold = threshold
            self.accepted = self.run = self.alarm = 0
            self.first_index = self.overflow = 0
        elif valid:
            index = min(self.accepted, 255)
            if self.accepted >= 256:
                self.overflow = 1
            self.accepted = min(self.accepted + 1, 256)
            if sample >= self.threshold:
                self.run = min(self.run + 1, self.limit)
                if self.run == self.limit and not self.alarm:
                    self.alarm = self.first_trip = 1
                    self.first_index = index
            else:
                self.run = 0
        return (self.run, self.alarm, self.first_trip,
                self.first_index, self.overflow)


def run(command, *, cwd=ROOT, env=None, stdin=None):
    result = subprocess.run(
        [str(item) for item in command], cwd=cwd, env=env, input=stdin,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
    )
    if result.returncode:
        output = result.stdout.decode("utf-8", "replace")
        raise RuntimeError(
            f"command failed ({result.returncode}): {command!r}\n{output[-4000:]}"
        )
    return result.stdout


def version(command, *, env=None):
    output = run(command, env=env).decode("utf-8", "replace")
    return next((line.strip() for line in output.splitlines() if line.strip()), "unknown")


def copy_iverilog(source: Path, destination: Path):
    shutil.copytree(source / "bin", destination / "bin")
    shutil.copytree(source / "lib" / "ivl", destination / "lib" / "ivl")


def resolve_tools(iv_root: Path | None, stage: Path):
    env = os.environ.copy()
    if iv_root is not None:
        copied = stage / "ucrt64"
        copy_iverilog(iv_root, copied)
        binary = copied / "bin"
        env["PATH"] = str(binary) + os.pathsep + env.get("PATH", "")
        return binary / "iverilog.exe", binary / "vvp.exe", env
    iverilog = shutil.which("iverilog")
    vvp = shutil.which("vvp")
    if not iverilog or not vvp:
        raise FileNotFoundError(
            "iverilog and vvp are required on PATH, or pass --iv-root"
        )
    return Path(iverilog).resolve(), Path(vvp).resolve(), env


def parse_rule(text: str):
    match = re.fullmatch(r"(\d+):(\d+)", text)
    if not match:
        raise argparse.ArgumentTypeError("rule must be THRESHOLD:N")
    threshold, hold = map(int, match.groups())
    if not 0 <= threshold <= 8191 or not 1 <= hold <= 16:
        raise argparse.ArgumentTypeError("threshold must be 0..8191 and N must be 1..16")
    return threshold, hold


def archived_score(design, threshold, hold):
    if threshold not in design["thresholds"]:
        return None
    width = len(design["thresholds"])
    index = (hold - 1) * width + design["thresholds"].index(threshold)
    cohort = design["holdout"]
    profile = cohort["profiles"][PROFILE]
    lead_index = design["leadUs"].index(LEAD_US)
    misses = profile["misses"][index]
    late = profile["late"][lead_index][index]
    return {
        "falseAlarms": profile["falseAlarms"][index],
        "misses": misses,
        "late": late,
        "onTime": cohort["hits"] - misses - late,
    }


def write_vector(stream, values):
    stream.write(" ".join(str(value) for value in values) + "\n")


def load_waves_and_vectors(rules, trace_path: Path):
    design = json.loads((ROOT / "validation" / "design.json").read_text(encoding="utf-8"))
    if design["phases"] != 32 or design["resolution"] != 1024:
        raise ValueError("validation/design.json has unexpected phase or resolution settings")
    if design["fronts"][PROFILE] != {"parasiticPct": 25, "bandwidthRatio": 1}:
        raise ValueError("section-07 profile 3 is not the dual-factor front end")

    command = ["node", "validation/rules_vectors.mjs"]
    process = subprocess.Popen(
        command, cwd=ROOT, text=True, encoding="utf-8", errors="strict",
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    if process.stdout is None or process.stderr is None:
        raise RuntimeError("failed to open waveform generator pipes")
    stats = {rule: Counter(falseAlarms=0, misses=0, late=0, onTime=0)
             for rule in rules}
    frames = {rule: 0 for rule in rules}
    valid_inputs = 0
    cycles = 0
    wave_hash = sha256()
    trace_hash = sha256()
    hit_frames = clear_frames = traces = 0
    with trace_path.open("w", encoding="ascii", newline="\n") as trace:
        reset_model = Alarm()
        expected = reset_model.tick(reset=1)
        line = " ".join(map(str, (1, 0, 0, 0, 0, 0, *expected))) + "\n"
        trace.write(line)
        trace_hash.update(line.encode("ascii"))
        cycles += 1
        for raw in process.stdout:
            wave_hash.update(raw.encode("utf-8"))
            item = json.loads(raw)
            traces += 1
            hit = item["hitUs"] is not None
            if hit:
                hit_frames += len(item["phases"])
            else:
                clear_frames += len(item["phases"])
            for threshold, hold in rules:
                for phase_samples in item["phases"]:
                    model = Alarm()
                    expected = model.tick(
                        arm=1, hold_minus_one=hold - 1, threshold=threshold
                    )
                    line = " ".join(map(str, (
                        0, 1, hold - 1, threshold, 0, 0, *expected
                    ))) + "\n"
                    trace.write(line)
                    trace_hash.update(line.encode("ascii"))
                    cycles += 1
                    alarm_us = None
                    for sample_index, (sample_us, code) in enumerate(phase_samples):
                        expected = model.tick(valid=1, sample=code)
                        line = " ".join(map(str, (
                            0, 0, hold - 1, threshold, 1, code, *expected
                        ))) + "\n"
                        trace.write(line)
                        trace_hash.update(line.encode("ascii"))
                        cycles += 1
                        valid_inputs += 1
                        if expected[2]:
                            if expected[3] != sample_index:
                                raise ValueError("first_index differs from the effective sample index")
                            alarm_us = sample_us
                    if model.alarm != (alarm_us is not None):
                        raise ValueError("alarm latch differs from first-trip observation")
                    if model.overflow:
                        raise ValueError("section-07 frame unexpectedly exceeded 256 samples")
                    frames[(threshold, hold)] += 1
                    score = stats[(threshold, hold)]
                    if not hit:
                        if alarm_us is not None:
                            score["falseAlarms"] += 1
                    elif alarm_us is None:
                        score["misses"] += 1
                    elif item["hitUs"] - alarm_us < LEAD_US:
                        score["late"] += 1
                    else:
                        score["onTime"] += 1
    stderr = process.stderr.read()
    returncode = process.wait()
    if returncode:
        raise RuntimeError(f"waveform generator failed ({returncode}): {stderr}")
    if traces != 310:
        raise ValueError(f"expected 310 holdout traces, found {traces}")
    if hit_frames != design["holdout"]["hits"] or clear_frames != design["holdout"]["clears"]:
        raise ValueError("holdout hit/clear frame totals differ from validation/design.json")
    score_rows = []
    for rule in rules:
        actual = dict(stats[rule])
        expected = archived_score(design, *rule)
        if expected is not None and actual != expected:
            raise ValueError(f"rule {rule} differs from validation/design.json: {actual} != {expected}")
        score_rows.append({
            "threshold": rule[0], "n": rule[1], "frames": frames[rule],
            **actual, "archivedMatch": expected is not None,
        })
    return {
        "design": design,
        "scores": score_rows,
        "traces": traces,
        "hitFramesPerRule": hit_frames,
        "clearFramesPerRule": clear_frames,
        "cycles": cycles,
        "validInputs": valid_inputs,
        "waveInputSha256": wave_hash.hexdigest(),
        "vectorTraceSha256": trace_hash.hexdigest(),
    }


def simulation_summary(output: str, label: str):
    line = next((row.strip() for row in output.splitlines()
                 if row.strip().endswith("mismatches=0")), None)
    if line is None:
        raise ValueError(f"{label} did not report zero mismatches")
    match = re.fullmatch(r"cycles=(\d+) valid=(\d+) mismatches=(\d+)", line)
    if not match:
        raise ValueError(f"unexpected {label} summary: {line}")
    cycles, valid, mismatches = map(int, match.groups())
    return {"cycles": cycles, "validInputs": valid, "mismatches": mismatches}


def simulate(iverilog, vvp, env, stage: Path, source: Path, label: str):
    shutil.copyfile(source, stage / "dut.sv")
    run([
        iverilog, "-g2012", "-s", "threshold_tb", "-o", "rules.vvp",
        "dut.sv", "threshold_tb.sv",
    ], cwd=stage, env=env)
    output = run([vvp, "rules.vvp"], cwd=stage, env=env).decode("utf-8", "strict")
    return simulation_summary(output, label)


def validate(rules, iv_root: Path | None, netlist: Path | None):
    started = perf_counter()
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="rules-hardware-") as temp_name:
        stage = Path(temp_name)
        iverilog, vvp, env = resolve_tools(iv_root, stage)
        shutil.copyfile(ROOT / "rtl" / "threshold_tb.sv", stage / "threshold_tb.sv")
        model = load_waves_and_vectors(rules, stage / "threshold_trace.txt")
        rtl = simulate(iverilog, vvp, env, stage,
                       ROOT / "rtl" / "threshold_trip.sv", "RTL")
        if rtl["cycles"] != model["cycles"] or rtl["validInputs"] != model["validInputs"]:
            raise ValueError("RTL summary differs from generated vectors")
        netlist_result = None
        if netlist is not None:
            netlist_result = simulate(iverilog, vvp, env, stage, netlist, "netlist")
            if netlist_result != rtl:
                raise ValueError("generic netlist replay differs from RTL replay")
        tool_version = version([iverilog, "-V"], env=env)

    functional = {
        "profile": PROFILE,
        "front": model["design"]["fronts"][PROFILE],
        "leadUs": LEAD_US,
        "holdoutTraces": model["traces"],
        "hitFramesPerRule": model["hitFramesPerRule"],
        "clearFramesPerRule": model["clearFramesPerRule"],
        "scores": model["scores"],
        "rtl": rtl,
        "mismatches": 0,
        "waveInputSha256": model["waveInputSha256"],
        "vectorTraceSha256": model["vectorTraceSha256"],
    }
    return {
        "schema": "pullinlab-rules-hardware-v1",
        "commands": {
            "write": "python -B validation/rules.py --write",
            "check": "python -B validation/rules.py",
            "extraRule": "python -B validation/rules.py --rule THRESHOLD:N",
        },
        "sourceSha256": {name: digest(ROOT / name) for name in SOURCE_PATHS},
        "functionalResults": functional,
        "runMetadata": {
            "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "runtimeSeconds": perf_counter() - started,
            "tools": {"python": platform.python_version(), "iverilog": tool_version},
            "genericNetlist": None if netlist is None else {
                "sha256": digest(netlist), "result": netlist_result,
            },
        },
        "limitations": [
            "The replay uses simulated section-07 MEMS and analog-front-end waveforms; no measured ADC or device data are included.",
            "The hardware receives quantized codes only; mechanical and analog dynamics remain software models.",
            "The 310 traces and 32 phases per rule are a fixed correlated grid, not a device failure probability.",
            "This check covers RTL and an optional generic netlist; it does not cover placement, routing, timing, power, bitstream or a physical board.",
        ],
    }


def comparable(document):
    copy = json.loads(json.dumps(document))
    copy.pop("runMetadata", None)
    return copy


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--rule", action="append", type=parse_rule,
                        help="repeatable THRESHOLD:N rule; defaults to 1504:1 and 1696:1")
    parser.add_argument("--iv-root", type=Path,
                        help="optional Icarus installation root; otherwise use PATH")
    parser.add_argument("--netlist", type=Path,
                        help="optional generic threshold_trip netlist")
    args = parser.parse_args()
    rules = tuple(args.rule) if args.rule else DEFAULT_RULES
    if len(set(rules)) != len(rules):
        raise ValueError("duplicate rules are not allowed")
    iv_root = args.iv_root.resolve() if args.iv_root else None
    if iv_root is not None and not (iv_root / "bin" / "iverilog.exe").is_file():
        raise FileNotFoundError(f"Icarus installation is incomplete: {iv_root}")
    netlist = args.netlist.resolve() if args.netlist else None
    if netlist is not None and not netlist.is_file():
        raise FileNotFoundError(f"generic netlist is absent: {netlist}")
    document = validate(rules, iv_root, netlist)
    if args.rule:
        print(json.dumps(document["functionalResults"], indent=2))
        return
    if args.write:
        RESULT.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {RESULT.relative_to(ROOT)}")
    else:
        if not RESULT.is_file():
            raise FileNotFoundError("validation/rules.json is absent; run --write")
        saved = json.loads(RESULT.read_text(encoding="utf-8"))
        if comparable(saved) != comparable(document):
            raise ValueError("validation/rules.json differs from recomputation")
        print("rules hardware validation matches")
    print(json.dumps({
        "functionalResults": document["functionalResults"],
        "runMetadata": document["runMetadata"],
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"rules hardware validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
