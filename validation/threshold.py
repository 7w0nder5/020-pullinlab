"""Verify threshold_trip against an independent model, synthesis and formal proof."""

from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import random
import re
import shutil
import subprocess
import sys
import tempfile
from time import perf_counter


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out" / "threshold-validation"
RESULT = ROOT / "validation" / "threshold.json"
SEED = 20020
SOURCE_PATHS = (
    "rtl/threshold_trip.sv",
    "rtl/threshold_reference.sv",
    "rtl/threshold_formal.sv",
    "rtl/threshold_prove.ys",
    "rtl/threshold_synth.ys",
    "rtl/threshold_ice40.ys",
    "rtl/threshold_tb.sv",
    "rtl/cap_trip.sv",
    "validation/threshold.py",
    "validation/threshold_compat_tb.sv",
    "validation/samples.mjs",
    "validation/study.json",
    "validation/readout.json",
)


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


class Reference:
    """Behavioral model with state named independently from the RTL."""

    def __init__(self):
        self.hold = 1
        self.trip_level = 1536
        self.streak = 0
        self.latched = 0
        self.pulse = 0
        self.trip_index = 0
        self.too_many = 0
        self.accepted = 0

    def tick(self, reset=0, arm=0, hold_minus_one=0, threshold=0,
             valid=0, sample=0):
        self.pulse = 0
        if reset:
            self.hold = 1
            self.trip_level = 1536
            self.streak = 0
            self.latched = 0
            self.trip_index = 0
            self.too_many = 0
            self.accepted = 0
        elif arm:
            self.hold = hold_minus_one + 1
            self.trip_level = threshold
            self.streak = 0
            self.latched = 0
            self.trip_index = 0
            self.too_many = 0
            self.accepted = 0
        elif valid:
            index = min(self.accepted, 255)
            if self.accepted >= 256:
                self.too_many = 1
            self.accepted = min(self.accepted + 1, 256)
            if sample >= self.trip_level:
                self.streak = min(self.streak + 1, self.hold)
                if self.streak == self.hold and not self.latched:
                    self.latched = 1
                    self.pulse = 1
                    self.trip_index = index
            else:
                self.streak = 0
        return (self.streak, self.latched, self.pulse,
                self.trip_index, self.too_many)


class VectorWriter:
    def __init__(self, trace, compat):
        self.trace = trace
        self.compat = compat
        self.model = Reference()
        self.cycles = 0
        self.valid = 0
        self.directed = 0
        self.random = 0
        self.real_frames = 0
        self.real_samples = 0
        self.compat_cycles = 0
        self.compat_valid = 0
        self.armed_thresholds = set()
        self.armed_holds = set()

    def tick(self, reset=0, arm=0, hold_minus_one=0, threshold=0,
             valid=0, sample=0, kind="directed", compat=False):
        expected = self.model.tick(reset, arm, hold_minus_one, threshold, valid, sample)
        if arm and not reset:
            self.armed_thresholds.add(threshold)
            self.armed_holds.add(hold_minus_one + 1)
        fields = (reset, arm, hold_minus_one, threshold, valid, sample, *expected)
        self.trace.write(" ".join(map(str, fields)) + "\n")
        self.cycles += 1
        self.valid += int(bool(valid and not reset and not arm))
        if kind == "directed":
            self.directed += 1
        elif kind == "random":
            self.random += 1
        if compat:
            if threshold != 1536 and arm and not reset:
                raise ValueError("compatibility frame must arm threshold 1536")
            self.compat.write(
                f"{reset} {arm} {hold_minus_one} {valid} {sample}\n"
            )
            self.compat_cycles += 1
            self.compat_valid += int(bool(valid and not reset and not arm))
        return expected


def directed(writer: VectorWriter):
    # Competing controls prove reset > arm > valid and establish default N=1/1536.
    writer.tick(reset=1, arm=1, hold_minus_one=15, threshold=8191,
                valid=1, sample=8191, compat=True)
    assert writer.tick(valid=1, sample=1535, compat=True) == (0, 0, 0, 0, 0)
    assert writer.tick(valid=1, sample=1536, compat=True) == (1, 1, 1, 1, 0)
    assert writer.tick(valid=0, sample=8191, compat=True) == (1, 1, 0, 1, 0)

    for hold in range(1, 17):
        for threshold in (0, 1, 1535, 1536, 1537, 8191):
            compat = threshold == 1536
            writer.tick(arm=1, hold_minus_one=hold - 1, threshold=threshold,
                        valid=1, sample=8191, compat=compat)
            # Pause inputs and changing pins outside arm must not change configuration.
            writer.tick(hold_minus_one=15 - (hold - 1), threshold=8191 - threshold,
                        valid=0, sample=8191, compat=compat)
            below = 0 if threshold else 0
            if threshold:
                writer.tick(valid=1, sample=threshold - 1, threshold=threshold,
                            compat=compat)
            for _ in range(hold):
                writer.tick(valid=1, sample=threshold, threshold=threshold,
                            compat=compat)
            writer.tick(valid=1, sample=8191, threshold=threshold, compat=compat)
            writer.tick(valid=1, sample=below, threshold=threshold, compat=compat)
        writer.tick(reset=1, arm=1, hold_minus_one=15, threshold=0,
                    valid=1, sample=8191, compat=True)

    # Exercise every programmable threshold at its exact comparator boundary.
    for threshold in range(8192):
        compat = threshold == 1536
        writer.tick(arm=1, hold_minus_one=0, threshold=threshold, compat=compat)
        if threshold:
            assert writer.tick(valid=1, sample=threshold - 1, threshold=threshold,
                               compat=compat)[:2] == (0, 0)
        assert writer.tick(valid=1, sample=threshold, threshold=threshold,
                           compat=compat)[:2] == (1, 1)

    # Alarm on the 257th valid input. Index saturates and overflow rises together.
    writer.tick(arm=1, hold_minus_one=0, threshold=8191, compat=False)
    for _ in range(256):
        writer.tick(valid=1, sample=0, threshold=8191)
    assert writer.tick(valid=1, sample=8191, threshold=8191) == (1, 1, 1, 255, 1)
    assert writer.tick(valid=0, sample=8191, threshold=8191) == (1, 1, 0, 255, 1)
    writer.tick(arm=1, hold_minus_one=15, threshold=8191)
    for _ in range(256):
        writer.tick(valid=1, sample=8191, threshold=8191)
    assert writer.model.trip_index == 15 and writer.model.too_many == 0
    writer.tick(valid=1, sample=8191, threshold=8191)
    assert writer.model.too_many == 1


def random_vectors(writer: VectorWriter):
    rng = random.Random(SEED)
    writer.tick(reset=1, compat=True, kind="random")
    for _ in range(20000):
        reset = int(rng.randrange(149) == 0)
        arm = int(rng.randrange(47) == 0)
        hold_minus_one = rng.randrange(16)
        threshold = rng.randrange(8192)
        valid = rng.randrange(2)
        sample = rng.randrange(8192)
        writer.tick(reset, arm, hold_minus_one, threshold, valid, sample,
                    kind="random", compat=False)
    # A separate fixed-threshold random stream is compared directly with cap_trip.
    writer.tick(reset=1, compat=True, kind="random")
    for _ in range(4096):
        reset = int(rng.randrange(149) == 0)
        arm = int(rng.randrange(47) == 0)
        writer.tick(reset, arm, rng.randrange(16), 1536, rng.randrange(2),
                    rng.randrange(8192), kind="random", compat=True)


def real_samples(writer: VectorWriter):
    for extra in ((), ("--readout",)):
        command = ["node", "validation/samples.mjs", *extra]
        process = subprocess.Popen(
            command, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding="utf-8", errors="strict",
        )
        assert process.stdout is not None
        for line in process.stdout:
            frame = json.loads(line)
            hold = frame["hold"]
            writer.tick(arm=1, hold_minus_one=hold - 1, threshold=1536,
                        compat=True, kind="real")
            writer.real_frames += 1
            for offset, (code, expected_count, expected_alarm) in enumerate(frame["samples"]):
                if offset % 29 == 0:
                    writer.tick(threshold=1536, valid=0, sample=code,
                                compat=True, kind="real")
                observed = writer.tick(threshold=1536, valid=1, sample=code,
                                       compat=True, kind="real")
                if observed[:2] != (expected_count, expected_alarm):
                    raise ValueError(
                        f"saved sample model differs in frame {writer.real_frames} "
                        f"at sample {offset}: {observed[:2]} != "
                        f"{(expected_count, expected_alarm)}"
                    )
                writer.real_samples += 1
        stderr = process.stderr.read() if process.stderr else ""
        returncode = process.wait()
        if returncode:
            raise RuntimeError(f"{command!r} failed ({returncode}): {stderr}")


def copy_iverilog(source: Path, destination: Path):
    shutil.copytree(source / "bin", destination / "bin")
    shutil.copytree(source / "lib" / "ivl", destination / "lib" / "ivl")


def run(command, cwd=ROOT, env=None):
    result = subprocess.run(
        [str(item) for item in command], cwd=cwd, env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False,
    )
    if result.returncode:
        output = result.stdout.decode("utf-8", "replace")
        raise RuntimeError(f"command failed ({result.returncode}): {command!r}\n{output[-4000:]}")
    return result.stdout


def version(command, cwd=ROOT, env=None):
    output = run(command, cwd=cwd, env=env).decode("utf-8", "replace")
    return next((line.strip() for line in output.splitlines() if line.strip()), "unknown")


def simulation_summary(output: str, label: str):
    line = next(
        (item.strip() for item in output.splitlines() if item.strip().endswith("mismatches=0")),
        None,
    )
    if line is None:
        raise ValueError(f"{label} simulation did not report zero mismatches: {output}")
    match = re.fullmatch(r"cycles=(\d+) valid=(\d+) mismatches=(\d+)", line)
    if not match:
        raise ValueError(f"{label} simulation summary has an unexpected form: {line}")
    cycles, valid, mismatches = map(int, match.groups())
    return {"cycles": cycles, "validInputs": valid, "mismatches": mismatches}


def simulate(iverilog, vvp, env, stage: Path, source: Path, label: str):
    shutil.copyfile(source, stage / "dut.sv")
    run([iverilog, "-g2012", "-s", "threshold_tb", "-o", "threshold.vvp",
         "dut.sv", "threshold_tb.sv"], cwd=stage, env=env)
    output = run([vvp, "threshold.vvp"], cwd=stage, env=env).decode("utf-8", "strict").strip()
    return simulation_summary(output, label)


def validate(yosys: Path, iv_root: Path | None):
    started = perf_counter()
    OUT.mkdir(parents=True, exist_ok=True)
    tool_versions = {
        "python": platform.python_version(),
        "platform": platform.platform(),
    }

    proof = run([yosys, "-s", "rtl/threshold_prove.ys"])
    (OUT / "threshold_prove.log").write_bytes(proof)
    proof_count = proof.count(b"SAT proof finished - no model found: SUCCESS!")
    if proof_count != 2:
        raise ValueError(f"expected two SAT proof successes, found {proof_count}")
    synthesis = run([yosys, "-s", "rtl/threshold_synth.ys"])
    (OUT / "threshold_synth.log").write_bytes(synthesis)
    ice40 = run([yosys, "-s", "rtl/threshold_ice40.ys"])
    (OUT / "threshold_ice40.log").write_bytes(ice40)
    tool_versions["yosys"] = version([yosys, "-V"])

    netlist = OUT / "threshold_netlist.v"
    ice40_json = OUT / "threshold_ice40.json"
    if not netlist.is_file() or not ice40_json.is_file():
        raise FileNotFoundError("threshold synthesis outputs are incomplete")
    mapped = json.loads(ice40_json.read_text(encoding="utf-8"))
    cells = Counter(
        cell["type"] for cell in mapped["modules"]["threshold_trip"]["cells"].values()
    )

    with tempfile.TemporaryDirectory(prefix="threshold-verify-") as temp_name:
        temp = Path(temp_name)
        env = os.environ.copy()
        if iv_root is not None:
            iv_stage = temp / "ucrt64"
            copy_iverilog(iv_root, iv_stage)
            iv_bin = iv_stage / "bin"
            iverilog = iv_bin / "iverilog.exe"
            vvp = iv_bin / "vvp.exe"
            env["PATH"] = str(iv_bin) + os.pathsep + env.get("PATH", "")
            tool_versions["iverilogDiscovery"] = "explicit --iv-root"
        else:
            iverilog_name = shutil.which("iverilog")
            vvp_name = shutil.which("vvp")
            if not iverilog_name or not vvp_name:
                raise FileNotFoundError(
                    "iverilog and vvp are required on PATH, or pass --iv-root"
                )
            iverilog = Path(iverilog_name).resolve()
            vvp = Path(vvp_name).resolve()
            tool_versions["iverilogDiscovery"] = "PATH"
        tool_versions["iverilog"] = version([iverilog, "-V"], env=env)

        stage = temp / "sim"
        stage.mkdir()
        shutil.copyfile(ROOT / "rtl" / "threshold_tb.sv", stage / "threshold_tb.sv")
        shutil.copyfile(ROOT / "validation" / "threshold_compat_tb.sv",
                        stage / "threshold_compat_tb.sv")
        trace_path = stage / "threshold_trace.txt"
        compat_path = stage / "threshold_compat.txt"
        with trace_path.open("w", encoding="ascii", newline="\n") as trace, \
                compat_path.open("w", encoding="ascii", newline="\n") as compat:
            writer = VectorWriter(trace, compat)
            directed(writer)
            random_vectors(writer)
            real_samples(writer)

        rtl_output = simulate(iverilog, vvp, env, stage,
                              ROOT / "rtl" / "threshold_trip.sv", "RTL")
        netlist_output = simulate(iverilog, vvp, env, stage, netlist, "netlist")

        run([iverilog, "-g2012", "-s", "threshold_compat_tb", "-o", "compat.vvp",
             str(ROOT / "rtl" / "cap_trip.sv"),
             str(ROOT / "rtl" / "threshold_trip.sv"),
             "threshold_compat_tb.sv"], cwd=stage, env=env)
        compat_raw = run([vvp, "compat.vvp"], cwd=stage, env=env).decode(
            "utf-8", "strict"
        ).strip()
        compat_output = simulation_summary(compat_raw, "1536 compatibility")

    return {
        "schema": "pullinlab-threshold-validation-v1",
        "commands": {
            "full": "python -B validation/threshold.py --write",
            "check": "python -B validation/threshold.py",
        },
        "sourcesSha256": {name: digest(ROOT / name) for name in SOURCE_PATHS},
        "coverage": {
            "cycles": writer.cycles,
            "validInputs": writer.valid,
            "directedCycles": writer.directed,
            "randomCycles": writer.random,
            "realFrames": writer.real_frames,
            "realSamples": writer.real_samples,
            "compatibilityCycles": writer.compat_cycles,
            "compatibilityValidInputs": writer.compat_valid,
            "thresholdRange": [0, 8191],
            "thresholdConfigurations": len(writer.armed_thresholds),
            "holdRange": [1, 16],
            "holdConfigurations": len(writer.armed_holds),
            "randomSeed": SEED,
        },
        "functionalResults": {
            "rtl": rtl_output,
            "genericNetlist": netlist_output,
            "fixed1536Compatibility": compat_output,
            "formalProofs": proof_count,
            "mismatches": 0,
        },
        "artifacts": [
            "out/threshold-validation/threshold_prove.log",
            "out/threshold-validation/threshold_synth.log",
            "out/threshold-validation/threshold_ice40.log",
            "out/threshold-validation/threshold_netlist.v",
            "out/threshold-validation/threshold_ice40.json",
        ],
        "runMetadata": {
            "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "runtimeSeconds": perf_counter() - started,
            "tools": tool_versions,
            "netlistSha256": digest(netlist),
            "ice40Cells": dict(sorted(cells.items())),
        },
        "limitations": [
            "The formal miter proves synchronous two-state equivalence to the separate history model; it does not model metastability, unknown-state propagation or clock-domain crossings.",
            "The real-sample replay uses simulated PullInLab trajectories and readout sequences; no measured MEMS, ADC or board data are included.",
            "The iCE40 result is synthesis resource mapping only; placement, routing, timing, power, bitstream and physical-board behavior are not checked.",
            "The fixed-threshold compatibility check compares threshold_trip directly with cap_trip at threshold 1536; programmable thresholds have no legacy-hardware counterpart.",
        ],
    }


def comparable(document):
    clean = json.loads(json.dumps(document))
    clean.pop("runMetadata", None)
    return clean


def resolve_executable(value: str) -> Path:
    direct = Path(value)
    if direct.is_file():
        return direct.resolve()
    found = shutil.which(value)
    if found:
        return Path(found).resolve()
    raise FileNotFoundError(f"executable not found: {value}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    parser.add_argument(
        "--yosys", default="yosys",
        help="Yosys executable name on PATH or an explicit path",
    )
    parser.add_argument(
        "--iv-root", type=Path,
        help="optional Icarus installation root; otherwise use iverilog and vvp from PATH",
    )
    args = parser.parse_args()
    yosys = resolve_executable(args.yosys)
    iv_root = args.iv_root.resolve() if args.iv_root else None
    if iv_root is not None and not (iv_root / "bin" / "iverilog.exe").is_file():
        raise FileNotFoundError(f"Icarus Verilog root is incomplete: {iv_root}")
    document = validate(yosys, iv_root)
    if args.write:
        RESULT.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {RESULT.relative_to(ROOT)}")
    else:
        if not RESULT.is_file():
            raise FileNotFoundError("validation/threshold.json is absent; run --write")
        saved = json.loads(RESULT.read_text(encoding="utf-8"))
        if comparable(saved) != comparable(document):
            raise ValueError("validation/threshold.json differs from recomputation")
        print("threshold validation matches")
    print(json.dumps({
        "coverage": document["coverage"],
        "functionalResults": document["functionalResults"],
        "runMetadata": document["runMetadata"],
    }, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"threshold validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
