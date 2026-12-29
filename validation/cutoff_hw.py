"""Verify cutoff_controller against an independent physical-clock model."""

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
OUT = ROOT / "out" / "cutoff-hw"
RESULT = ROOT / "validation" / "cutoff_hw.json"
SOURCES = (
    "rtl/threshold_trip.sv", "rtl/threshold_reference.sv",
    "rtl/cutoff_controller.sv", "rtl/cutoff_reference.sv",
    "rtl/cutoff_formal.sv", "rtl/cutoff_prove.ys", "rtl/cutoff_synth.ys",
    "rtl/cutoff_tb.sv", "validation/cutoff_vectors.mjs",
    "validation/cutoff_hw.py", "src/cutoff.mjs", "validation/cutoff.json",
)


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


class Threshold:
    def __init__(self):
        self.limit = 1
        self.threshold = 1536
        self.run = self.alarm = self.pulse = self.index = self.overflow = 0
        self.count = 0

    def tick(self, reset, arm, hold_minus_one, threshold, valid, sample):
        self.pulse = 0
        if reset:
            self.limit, self.threshold = 1, 1536
            self.run = self.alarm = self.index = self.overflow = self.count = 0
        elif arm:
            self.limit, self.threshold = hold_minus_one + 1, threshold
            self.run = self.alarm = self.index = self.overflow = self.count = 0
        elif valid:
            current = min(self.count, 255)
            if self.count >= 256:
                self.overflow = 1
            self.count = min(self.count + 1, 256)
            if sample < self.threshold:
                self.run = 0
            elif self.run < self.limit:
                self.run += 1
                if self.run == self.limit and not self.alarm:
                    self.alarm = self.pulse = 1
                    self.index = current
        return self.run, self.alarm, self.pulse, self.index, self.overflow


class Controller:
    def __init__(self):
        self.threshold = Threshold()
        self.delay = self.remaining = 0
        self.pending = self.latched = 0
        self.previous_pulse = 0

    def tick(self, reset=0, arm=0, hold_minus_one=0, threshold=0,
             valid=0, sample=0, delay_ticks=0):
        previous = self.previous_pulse
        values = self.threshold.tick(
            reset, arm, hold_minus_one, threshold, valid, sample
        )
        pulse = values[2]
        if reset or arm:
            self.delay = delay_ticks
            self.pending = self.latched = self.remaining = 0
        elif not self.latched:
            if previous:
                if self.delay <= 1:
                    self.latched = 1
                    self.pending = self.remaining = 0
                else:
                    self.pending = 1
                    self.remaining = self.delay - 1
            elif self.pending:
                if self.remaining <= 1:
                    self.latched = 1
                    self.pending = self.remaining = 0
                else:
                    self.remaining -= 1
        cut = int(bool(self.latched or (pulse and self.delay == 0)))
        self.previous_pulse = pulse
        return (*values, cut)


class Trace:
    def __init__(self, stream):
        self.stream = stream
        self.model = Controller()
        self.cycles = self.valid = self.directed = self.real = 0

    def tick(self, reset=0, arm=0, hold_minus_one=0, threshold=0,
             valid=0, sample=0, delay_ticks=0, kind="directed"):
        expected = self.model.tick(
            reset, arm, hold_minus_one, threshold, valid, sample, delay_ticks
        )
        fields = (reset, arm, hold_minus_one, threshold, valid, sample,
                  delay_ticks, *expected)
        self.stream.write(" ".join(map(str, fields)) + "\n")
        self.cycles += 1
        self.valid += int(bool(valid and not reset and not arm))
        if kind == "directed":
            self.directed += 1
        else:
            self.real += 1
        return expected


def directed(trace: Trace):
    # reset captures delay and overrides a simultaneous arm and valid sample.
    trace.tick(reset=1, arm=1, hold_minus_one=15, threshold=8191,
               valid=1, sample=8191, delay_ticks=1)
    assert trace.tick(valid=1, sample=1536, delay_ticks=511)[-1] == 0
    assert trace.tick(valid=0, sample=0, delay_ticks=511)[-1] == 1

    # D=0 is visible after the same sampling edge.
    trace.tick(arm=1, hold_minus_one=0, threshold=1504, delay_ticks=0)
    assert trace.tick(valid=1, sample=1504, delay_ticks=256)[-1] == 1

    # Each nonzero delay is measured in physical clocks, independent of valid.
    for delay in (1, 32, 64, 256):
        trace.tick(arm=1, hold_minus_one=0, threshold=1504,
                   delay_ticks=delay, valid=1, sample=8191)
        assert trace.tick(valid=1, sample=1504, delay_ticks=0)[-1] == 0
        for edge in range(1, delay + 1):
            cut = trace.tick(valid=int(edge % 11 == 0), sample=0, delay_ticks=0)[-1]
            assert cut == int(edge == delay)
        assert trace.tick(valid=0, sample=0)[-1] == 1

    # arm during a pending delay clears it and captures the replacement delay.
    trace.tick(arm=1, hold_minus_one=0, threshold=1504, delay_ticks=64)
    trace.tick(valid=1, sample=1504)
    for _ in range(7):
        trace.tick(valid=0)
    assert trace.tick(arm=1, hold_minus_one=0, threshold=1504,
                      delay_ticks=1)[-1] == 0
    trace.tick(valid=1, sample=1504)
    assert trace.tick(valid=0)[-1] == 1

    # reset clears an already latched cut and captures its new delay setting.
    assert trace.tick(reset=1, delay_ticks=32)[-1] == 0


def read_real_cases():
    result = subprocess.run(
        ["node", "validation/cutoff_vectors.mjs"], cwd=ROOT,
        text=True, encoding="utf-8", errors="strict",
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
    )
    if result.returncode:
        raise RuntimeError(result.stderr[-4000:])
    cases = [json.loads(line) for line in result.stdout.splitlines() if line]
    if [item["label"] for item in cases] != [
        "inertia-delay-0", "inertia-delay-32", "inertia-delay-64",
        "missed-trip", "quiet-no-stop", "long-delay",
    ]:
        raise ValueError("unexpected cutoff vector labels")
    return cases, sha256(result.stdout.encode("utf-8")).hexdigest()


def real_vectors(trace: Trace, cases):
    summaries = []
    for item in cases:
        trace.tick(reset=1, delay_ticks=item["delay"], kind="real")
        trace.tick(arm=1, hold_minus_one=item["n"] - 1,
                   threshold=item["threshold"], delay_ticks=item["delay"],
                   kind="real")
        codes = item["samples"]
        sample_index = 0
        first_cut = None
        first_alarm = None
        for tick in range(item["observationTicks"]):
            valid = int(tick >= item["phase"] and
                        (tick - item["phase"]) % 32 == 0 and
                        sample_index < len(codes))
            sample = codes[sample_index] if valid else 0
            values = trace.tick(valid=valid, sample=sample, kind="real")
            if valid:
                sample_index += 1
            if values[2] and first_alarm is None:
                first_alarm = tick
            if values[-1] and first_cut is None:
                first_cut = tick
        if sample_index != len(codes):
            raise ValueError(f"{item['label']} did not consume every sample")
        if first_alarm != item["alarmTick"]:
            raise ValueError(
                f"{item['label']} alarm tick {first_alarm} != {item['alarmTick']}"
            )
        if first_cut != item["cutTick"]:
            raise ValueError(
                f"{item['label']} cut tick {first_cut} != {item['cutTick']}"
            )
        summaries.append({key: item[key] for key in (
            "label", "threshold", "n", "delay", "phase", "outcome",
            "alarmTick", "cutTick", "observationTicks",
        )})
    return summaries


def run(command, cwd=ROOT, env=None):
    result = subprocess.run(
        [str(item) for item in command], cwd=cwd, env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
    )
    if result.returncode:
        output = result.stdout.decode("utf-8", "replace")
        raise RuntimeError(f"command failed ({result.returncode}): {command!r}\n{output[-4000:]}")
    return result.stdout


def copy_iverilog(source: Path, destination: Path):
    shutil.copytree(source / "bin", destination / "bin")
    shutil.copytree(source / "lib" / "ivl", destination / "lib" / "ivl")


def tools(iv_root: Path | None):
    if iv_root is None:
        compiler, runtime = shutil.which("iverilog"), shutil.which("vvp")
        if not compiler or not runtime:
            raise FileNotFoundError("iverilog and vvp are required on PATH, or pass --iv-root")
        return Path(compiler), Path(runtime), os.environ.copy(), None
    return None, None, None, iv_root


def simulation(stage, compiler, runtime, env, source, label, include_threshold):
    shutil.copyfile(source, stage / "dut.sv")
    sources = ["dut.sv"]
    if include_threshold:
        sources.append("threshold_trip.sv")
    sources.append("cutoff_tb.sv")
    run([compiler, "-g2012", "-s", "cutoff_tb", "-o", "cutoff.vvp", *sources],
        cwd=stage, env=env)
    output = run([runtime, "cutoff.vvp"], cwd=stage, env=env).decode("utf-8", "strict")
    line = next((line.strip() for line in output.splitlines()
                 if line.strip().endswith("mismatches=0")), None)
    match = re.fullmatch(r"cycles=(\d+) valid=(\d+) mismatches=0", line or "")
    if not match:
        raise ValueError(f"{label} simulation did not report zero mismatches")
    return {"cycles": int(match[1]), "validInputs": int(match[2]), "mismatches": 0}


def resolve(value):
    path = Path(value)
    if path.is_file():
        return path.resolve()
    found = shutil.which(value)
    if not found:
        raise FileNotFoundError(f"executable not found: {value}")
    return Path(found).resolve()


def validate(yosys, iv_root):
    started = perf_counter()
    OUT.mkdir(parents=True, exist_ok=True)
    proof = run([yosys, "-s", "rtl/cutoff_prove.ys"])
    (OUT / "cutoff_prove.log").write_bytes(proof)
    proofs = proof.count(b"SAT proof finished - no model found: SUCCESS!")
    if proofs != 2:
        raise ValueError(f"expected two proof successes, found {proofs}")
    synthesis = run([yosys, "-s", "rtl/cutoff_synth.ys"])
    (OUT / "cutoff_synth.log").write_bytes(synthesis)
    netlist = OUT / "cutoff_netlist.v"
    if not netlist.is_file():
        raise FileNotFoundError("generic cutoff netlist was not generated")

    with tempfile.TemporaryDirectory(prefix="cutoff-hw-") as temporary:
        temp = Path(temporary)
        if iv_root is None:
            compiler, runtime = resolve("iverilog"), resolve("vvp")
            env = os.environ.copy()
        else:
            staged = temp / "ucrt64"
            copy_iverilog(iv_root, staged)
            compiler, runtime = staged / "bin/iverilog.exe", staged / "bin/vvp.exe"
            env = os.environ.copy()
            env["PATH"] = str(staged / "bin") + os.pathsep + env.get("PATH", "")
        stage = temp / "simulation"
        stage.mkdir()
        shutil.copyfile(ROOT / "rtl/threshold_trip.sv", stage / "threshold_trip.sv")
        shutil.copyfile(ROOT / "rtl/cutoff_tb.sv", stage / "cutoff_tb.sv")
        cases, vectors_sha = read_real_cases()
        with (stage / "cutoff_trace.txt").open("w", encoding="ascii", newline="\n") as stream:
            trace = Trace(stream)
            directed(trace)
            real_summary = real_vectors(trace, cases)
        rtl = simulation(stage, compiler, runtime, env,
                         ROOT / "rtl/cutoff_controller.sv", "RTL", True)
        generic = simulation(stage, compiler, runtime, env, netlist, "netlist", False)
        if rtl != generic:
            raise ValueError("RTL and generic netlist replay summaries differ")
        iv_version = run([compiler, "-V"], env=env).decode("utf-8", "replace").splitlines()[0]

    yosys_version = run([yosys, "-V"]).decode("utf-8", "replace").splitlines()[0]
    return {
        "schema": "pullinlab-cutoff-hardware-v1",
        "commands": {
            "write": "python -B validation/cutoff_hw.py --write",
            "check": "python -B validation/cutoff_hw.py",
        },
        "sourcesSha256": {name: digest(ROOT / name) for name in SOURCES},
        "coverage": {
            "cycles": trace.cycles, "validInputs": trace.valid,
            "directedCycles": trace.directed, "realCycles": trace.real,
            "delays": [0, 1, 32, 64, 256], "realCases": real_summary,
        },
        "functionalResults": {
            "rtl": rtl, "genericNetlist": generic,
            "formalProofs": proofs, "mismatches": 0,
            "vectorsSha256": vectors_sha,
        },
        "runMetadata": {
            "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "runtimeSeconds": perf_counter() - started,
            "tools": {"python": platform.python_version(),
                      "yosys": yosys_version, "iverilog": iv_version},
            "netlistSha256": digest(netlist),
        },
        "limitations": [
            "The controller proof uses synchronous two-state semantics and does not cover metastability or clock-domain crossings.",
            "Real vectors come from simulated PullInLab motion and readout; no measured MEMS, ADC, switch or board data are included.",
            "The hardware asserts an ideal digital cut command; switch transition, residual charge, contact, routing, timing, power and physical-board behavior are outside this check.",
        ],
    }


def comparable(document):
    clean = json.loads(json.dumps(document))
    clean.pop("runMetadata", None)
    return clean


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--yosys", default="yosys")
    parser.add_argument("--iv-root", type=Path)
    args = parser.parse_args()
    yosys = resolve(args.yosys)
    iv_root = args.iv_root.resolve() if args.iv_root else None
    if iv_root is not None and not (iv_root / "bin/iverilog.exe").is_file():
        raise FileNotFoundError(f"Icarus root is incomplete: {iv_root}")
    document = validate(yosys, iv_root)
    if args.write:
        RESULT.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {RESULT.relative_to(ROOT)}")
    else:
        saved = json.loads(RESULT.read_text(encoding="utf-8"))
        if comparable(saved) != comparable(document):
            raise ValueError("cutoff_hw.json differs from recomputation")
        print("cutoff hardware validation matches")
    print(json.dumps({"coverage": document["coverage"],
                      "functionalResults": document["functionalResults"],
                      "runMetadata": document["runMetadata"]}, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"cutoff hardware validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
