"""Recompute the full-parameter controller proof and replay every cover witness."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from time import perf_counter


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "out" / "proof"
PROOF = ROOT / "proof"
COVERS = (
    ("priority", "cover_priority.ys", ("cover_reset_priority", "cover_arm_priority", "cover_valid_pause", "cover_config_held"), 4),
    ("delay0", "cover_delay0.ys", ("cover_delay0_trip", "cover_alarm_lock", "cover_cut_lock"), 5),
    ("delay1", "cover_delay1.ys", ("cover_delay1_cut",), 5),
    ("delay511", "cover_delay511.ys", ("cover_delay511_cut",), 515),
    ("index255", "cover_index255.ys", ("cover_index255",), 259),
    ("overflow257", "cover_overflow257.ys", ("cover_overflow257",), 260),
)
INPUTS = ("reset", "arm", "hold_minus_one", "threshold", "valid", "sample", "delay_ticks")
OUTPUTS = ("observe_run_length", "observe_alarm", "observe_first_trip", "observe_first_index", "observe_overflow", "observe_cut_active")


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def resolve(value: str) -> Path:
    path = Path(value)
    if path.is_file():
        return path.resolve()
    found = shutil.which(value)
    if not found:
        raise FileNotFoundError(f"executable not found: {value}")
    return Path(found).resolve()


def execute(command, cwd=ROOT, env=None):
    started = perf_counter()
    result = subprocess.run([str(item) for item in command], cwd=cwd, env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False)
    seconds = perf_counter() - started
    if result.returncode:
        text = result.stdout.decode("utf-8", "replace")
        raise RuntimeError(f"command failed ({result.returncode}): {command!r}\n{text[-8000:]}")
    return result.stdout, seconds


def parse_vcd(path: Path):
    names, values, snapshots = {}, {}, []
    current_time, changed = None, False
    for raw in path.read_text(encoding="ascii").splitlines():
        line = raw.strip()
        match = re.fullmatch(r"\$var\s+\w+\s+\d+\s+(\S+)\s+(\\?\S+)\s+\$end", line)
        if match:
            names[match.group(1)] = match.group(2).lstrip("\\")
            continue
        if line.startswith("#"):
            if current_time is not None and changed:
                snapshots.append((current_time, values.copy()))
            current_time, changed = int(line[1:]), False
            continue
        match = re.fullmatch(r"b([01x]+)\s+(\S+)", line)
        if match and match.group(2) in names:
            if "x" in match.group(1):
                raise ValueError(f"unknown public witness value: {line}")
            values[names[match.group(2)]] = int(match.group(1), 2)
            changed = True
            continue
        match = re.fullmatch(r"([01x])(\S+)", line)
        if match and match.group(2) in names:
            if match.group(1) == "x":
                raise ValueError(f"unknown public witness value: {line}")
            values[names[match.group(2)]] = int(match.group(1))
            changed = True
    if current_time is not None and changed:
        snapshots.append((current_time, values.copy()))
    return snapshots


def export_stimulus(vcd: Path, stimulus: Path):
    snapshots = parse_vcd(vcd)
    rows = []
    for index in range(len(snapshots) - 1):
        before, after = snapshots[index][1], snapshots[index + 1][1]
        missing = [name for name in INPUTS if name not in before] + [name for name in OUTPUTS if name not in after]
        if missing:
            raise ValueError(f"missing witness signals in {vcd.name}: {missing}")
        rows.append([before[name] for name in INPUTS] + [after[name] for name in OUTPUTS])
    stimulus.write_text("".join(" ".join(map(str, row)) + "\n" for row in rows), encoding="ascii")
    return len(rows), snapshots[-1][0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--yosys", default="yosys")
    parser.add_argument("--iv-root", type=Path)
    args = parser.parse_args()
    started = perf_counter()
    OUT.mkdir(parents=True, exist_ok=True)
    yosys = resolve(args.yosys)
    temporary = None
    if args.iv_root:
        iv_root = args.iv_root.resolve()
        source_compiler, source_runtime = iv_root / "bin" / "iverilog.exe", iv_root / "bin" / "vvp.exe"
        if not source_compiler.is_file() or not source_runtime.is_file():
            raise FileNotFoundError("Icarus root must contain bin/iverilog.exe and bin/vvp.exe")
        temporary = tempfile.TemporaryDirectory(prefix="pullin-proof-iv-")
        staged = Path(temporary.name) / "ucrt64"
        shutil.copytree(iv_root / "bin", staged / "bin")
        shutil.copytree(iv_root / "lib" / "ivl", staged / "lib" / "ivl")
        compiler, runtime = staged / "bin" / "iverilog.exe", staged / "bin" / "vvp.exe"
        env = os.environ.copy()
        env["PATH"] = str(staged / "bin") + os.pathsep + env.get("PATH", "")
    else:
        compiler, runtime = resolve("iverilog"), resolve("vvp")
        env = os.environ.copy()

    protected = (ROOT / "rtl" / "threshold_trip.sv", ROOT / "rtl" / "threshold_reference.sv", ROOT / "rtl" / "cutoff_controller.sv")
    before = {path.relative_to(ROOT).as_posix(): digest(path) for path in protected}
    proof_log, proof_seconds = execute([yosys, "-s", "proof/prove.ys"])
    (OUT / "prove.log").write_bytes(proof_log)
    proof_successes = proof_log.count(b"SAT proof finished - no model found: SUCCESS!")
    if proof_successes != 4:
        raise ValueError(f"expected four formal proof successes, found {proof_successes}")

    cover_results = []
    for label, script, targets, depth in COVERS:
        log, seconds = execute([yosys, "-s", f"proof/{script}"])
        (OUT / f"cover_{label}.log").write_bytes(log)
        if b"SAT solving finished - model found:" not in log:
            raise ValueError(f"cover {label} did not produce a SAT witness")
        vcd, stimulus = OUT / f"cover_{label}.vcd", OUT / f"cover_{label}.stim"
        rows, final_time = export_stimulus(vcd, stimulus)
        cover_results.append({"label": label, "targets": list(targets), "formalDepth": depth,
                              "formalSeconds": seconds, "stimulusRows": rows,
                              "finalVcdTime": final_time, "vcdSha256": digest(vcd),
                              "stimulusSha256": digest(stimulus)})

    replay_vvp = OUT / "replay.vvp"
    compile_log, compile_seconds = execute([compiler, "-g2012", "-s", "replay_tb", "-o", "out/proof/replay.vvp",
                                            "rtl/threshold_trip.sv", "rtl/cutoff_controller.sv",
                                            "proof/replay_tb.sv"], env=env)
    (OUT / "replay_compile.log").write_bytes(compile_log)
    replay_results = []
    for item in cover_results:
        shutil.copyfile(OUT / f"cover_{item['label']}.stim", OUT / "witness.stim")
        log, seconds = execute([runtime, replay_vvp], cwd=OUT, env=env)
        text = log.decode("utf-8", "replace")
        match = re.search(r"rows=(\d+) mismatches=(\d+)", text)
        if not match or int(match.group(2)) != 0:
            raise ValueError(f"RTL witness replay failed for {item['label']}: {text}")
        (OUT / f"replay_{item['label']}.log").write_bytes(log)
        replay_results.append({"label": item["label"], "rows": int(match.group(1)), "mismatches": 0, "seconds": seconds})

    mutation_vvp = OUT / "mutation.vvp"
    mutation_compile, mutation_compile_seconds = execute([compiler, "-g2012", "-s", "mutation_tb", "-o", "out/proof/mutation.vvp",
                                                           "rtl/threshold_trip.sv", "rtl/cutoff_controller.sv",
                                                           "proof/cutoff_controller_mutant.sv", "proof/mutation_tb.sv"], env=env)
    (OUT / "mutation_compile.log").write_bytes(mutation_compile)
    mutation_log, mutation_seconds = execute([runtime, mutation_vvp], cwd=OUT, env=env)
    mutation_text = mutation_log.decode("utf-8", "replace")
    if "mutation_detected edge=4 good_cut=1 bad_cut=0" not in mutation_text:
        raise ValueError(f"deliberate mutation was not detected: {mutation_text}")
    (OUT / "mutation.log").write_bytes(mutation_log)

    after = {path.relative_to(ROOT).as_posix(): digest(path) for path in protected}
    if before != after:
        raise ValueError("protected RTL sources changed during proof run")
    yosys_version = execute([yosys, "-V"])[0].decode("utf-8", "replace").splitlines()[0]
    iv_version = execute([compiler, "-V"], env=env)[0].decode("utf-8", "replace").splitlines()[0]
    result = {
        "schema": "pullinlab-full-parameter-proof-v1",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "commands": {"recompute": "python -B proof/run.py --yosys <yosys-executable> --iv-root <Icarus-root>",
                     "pathMode": "When both tools are on PATH, omit --yosys and --iv-root."},
        "tools": {"yosys": yosys_version, "iverilog": iv_version},
        "sourceSha256": {**after, **{path.relative_to(ROOT).as_posix(): digest(path) for path in sorted(PROOF.glob("*")) if path.is_file()}},
        "formal": {"proofSuccesses": proof_successes, "proofSeconds": proof_seconds,
                   "semantics": "synchronous two-state, arbitrary inputs; reset establishes the relation, consistent and properties_ok each have a one-step inductive proof, and properties_ok also has a reset-based depth-3 check",
                   "parameterBounds": {"threshold": [0, 8191], "holdMinusOne": [0, 15], "delayTicks": [0, 511]},
                   "absoluteDeadlineCounterBits": 10, "maximumDeadlineDistance": 511},
        "covers": cover_results,
        "rtlReplay": {"compileSeconds": compile_seconds, "results": replay_results, "mismatches": 0},
        "mutation": {"description": "D=1 waits one extra physical edge", "detected": True,
                     "witnessEdge": 4, "goodCut": 1, "mutatedCut": 0,
                     "compileSeconds": mutation_compile_seconds, "seconds": mutation_seconds},
        "protectedSourcesUnchanged": True,
        "runtimeSeconds": perf_counter() - started,
        "limitations": [
            "The proof uses synchronous two-state semantics and does not model metastability, clock-domain crossings, analog switch delay, placement, routing, timing, power or a physical board.",
            "The modulo-1024 deadline reference is valid because delay_ticks is at most 511; no scheduled event can survive a full counter wrap.",
            "Cover traces establish reachability for the listed transition classes. They do not enumerate every possible input history.",
            "RTL replay checks stimuli exported from formal witnesses; it is not a gate-level or post-route replay.",
        ],
    }
    (OUT / "result.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    if temporary is not None:
        temporary.cleanup()
    print(json.dumps({"proofSuccesses": proof_successes, "covers": len(cover_results),
                      "coverTargets": sum(len(item["targets"]) for item in cover_results),
                      "replayRows": sum(item["rows"] for item in replay_results),
                      "mismatches": 0, "mutationDetected": True,
                      "runtimeSeconds": result["runtimeSeconds"]}, indent=2))


if __name__ == "__main__":
    main()
