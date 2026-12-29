"""Independently recompute the archived PullInLab noise study.

The Node subprocess only emits raw 1024-step readout codes from prepareReadout.
This file implements the retained integer-offset Markov process directly over
every offset.  It never imports or calls src/noise.mjs.

Run from the repository root with Python 3.11+, NumPy, and Node.js 22+.

    python -B validation/noise.py --write
    python -B validation/noise.py
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import math
from pathlib import Path
import platform
import struct
import subprocess
import sys
from time import perf_counter

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "validation" / "noise.json"
REFERENCE = ROOT / "validation" / "noise-reference.json"
SOURCE_PATHS = (
    "src/lab.mjs",
    "src/readout.mjs",
    "src/paired.mjs",
    "src/design.mjs",
    "src/noise.mjs",
    "validation/noise.json",
)
NODE_SOURCE = r"""
import {DEFAULTS} from './src/lab.mjs'
import {prepareReadout} from './src/readout.mjs'
import {designCases,DESIGN_RESOLUTION} from './src/design.mjs'
const front=JSON.parse(process.argv[1])
for(const item of designCases('holdout')){
  const {dampingMilli,voltagePct,drive}=item
  const measure=prepareReadout({...DEFAULTS,dampingMilli,voltagePct},drive,DESIGN_RESOLUTION)
  const {hitUs,phases}=measure(front)
  process.stdout.write(JSON.stringify({dampingMilli,voltagePct,drive,hitUs,phases})+'\n')
}
"""
FLOAT_TOLERANCE = 5e-9


def file_sha256(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def read_archive() -> dict:
    data = json.loads(ARCHIVE.read_text(encoding="utf-8"))
    if set(data) != {"front", "leadUs", "hits", "clears", "rows", "examples"}:
        raise ValueError("validation/noise.json has an unexpected top-level structure")
    if not isinstance(data["rows"], list) or len(data["rows"]) != 60:
        raise ValueError("validation/noise.json must contain exactly 60 rows")
    if not isinstance(data["examples"], list) or len(data["examples"]) != 4:
        raise ValueError("validation/noise.json must contain exactly four examples")
    required = {
        "threshold", "n", "amplitude", "retention", "onTime", "late",
        "miss", "falseAlarm", "ambiguous",
    }
    for index, row in enumerate(data["rows"]):
        if set(row) != required:
            raise ValueError(f"noise row {index} has an unexpected structure")
    rules = list(dict.fromkeys((row["threshold"], row["n"]) for row in data["rows"]))
    amplitudes = list(dict.fromkeys(row["amplitude"] for row in data["rows"]))
    retentions = list(dict.fromkeys(row["retention"] for row in data["rows"]))
    if len(rules) != 4 or len(amplitudes) != 5 or len(retentions) != 3:
        raise ValueError("noise archive does not have a 4 x 5 x 3 design")
    expected = [(a, b, c) for a in rules for b in amplitudes for c in retentions]
    actual = [(row["threshold"], row["n"], row["amplitude"], row["retention"])
              for row in data["rows"]]
    if actual != [(rule[0], rule[1], amplitude, retention)
                  for rule, amplitude, retention in expected]:
        raise ValueError("noise archive rows are not in rule/amplitude/retention order")
    return data


def first_index(codes: np.ndarray, threshold: int, hold: int, delta: int):
    streak = 0
    for index, code in enumerate(codes):
        if int(code) + delta >= threshold:
            streak += 1
            if streak == hold:
                return index
        else:
            streak = 0
    return None


def direct_offset_batch(codes: np.ndarray, times: np.ndarray, lengths: np.ndarray,
                        hit_us: float | None, threshold: int, hold: int,
                        amplitude: int, retentions: np.ndarray, lead_us: float):
    """Evaluate every integer offset without merging comparator-equivalent bins."""
    phases, clocks = codes.shape
    offsets = np.arange(-amplitude, amplitude + 1, dtype=np.int16)
    width = len(offsets)
    count = len(retentions)
    state = np.zeros((phases, count, width, hold), dtype=np.float64)
    state[:, :, :, 0] = 1.0 / width
    trip = np.zeros((phases, count), dtype=np.float64)
    on_time = np.zeros_like(trip)
    late = np.zeros_like(trip)
    silent = np.ones_like(trip)
    rho = retentions.reshape(1, count, 1, 1)
    redraw = (1.0 - rho) / width

    for clock in range(clocks):
        active = clock < lengths
        if not np.any(active):
            break
        high = codes[:, clock, None] + offsets[None, :] >= threshold
        nxt = state.copy()
        active_index = np.flatnonzero(active)
        current = state[active_index]
        current_high = high[active_index]
        updated = np.zeros_like(current)
        fired = np.zeros((len(active_index), count), dtype=np.float64)
        for streak in range(hold):
            mass = current[:, :, :, streak]
            low_mass = np.where(current_high[:, None, :], 0.0, mass)
            updated[:, :, :, 0] += low_mass
            high_mass = np.where(current_high[:, None, :], mass, 0.0)
            if streak + 1 == hold:
                fired += high_mass.sum(axis=2)
            else:
                updated[:, :, :, streak + 1] += high_mass
        totals = updated.sum(axis=2)
        updated = rho * updated + redraw * totals[:, :, None, :]
        nxt[active_index] = updated
        state = nxt
        trip[active_index] += fired
        silent[active_index] = updated.sum(axis=(2, 3))
        if hit_us is not None:
            timely = hit_us - times[active_index, clock] >= lead_us
            on_time[active_index] += fired * timely[:, None]
            late[active_index] += fired * (~timely)[:, None]

    conservation = np.max(np.abs(trip + silent - 1.0))
    if conservation > 2e-11:
        raise ValueError(f"direct offset probability is not conserved: {conservation}")
    return trip, silent, on_time, late


def batch_from_phases(phases: list[dict]):
    if len(phases) != 32 or [item.get("phase") for item in phases] != list(range(32)):
        raise ValueError("raw readout must contain phases 0 through 31")
    lengths = np.array([len(item["samples"]) for item in phases], dtype=np.int32)
    width = int(lengths.max(initial=0))
    codes = np.zeros((32, width), dtype=np.int16)
    times = np.zeros((32, width), dtype=np.float64)
    for phase, item in enumerate(phases):
        previous = -1.0
        for clock, sample in enumerate(item["samples"]):
            if not isinstance(sample, dict) or not {"us", "code"}.issubset(sample):
                raise ValueError("raw sample lacks us or code")
            value = sample["code"]
            instant = sample["us"]
            if not isinstance(value, int) or not 0 <= value <= 8191:
                raise ValueError("raw sample code is invalid")
            if not isinstance(instant, (int, float)) or not math.isfinite(instant) or instant <= previous:
                raise ValueError("raw sample time is invalid")
            codes[phase, clock] = value
            times[phase, clock] = instant
            previous = instant
    return codes, times, lengths


def empty_row(source: dict) -> dict:
    return {
        "threshold": source["threshold"],
        "n": source["n"],
        "amplitude": source["amplitude"],
        "retention": source["retention"],
        "onTime": 0.0,
        "late": 0.0,
        "miss": 0.0,
        "falseAlarm": 0.0,
        "ambiguous": 0,
    }


def recompute(archive: dict) -> dict:
    started = perf_counter()
    rows = [empty_row(row) for row in archive["rows"]]
    rules = list(dict.fromkeys((row["threshold"], row["n"]) for row in rows))
    amplitudes = list(dict.fromkeys(row["amplitude"] for row in rows))
    retentions = np.array(
        list(dict.fromkeys(row["retention"] for row in rows)), dtype=np.float64
    )
    lookup = {
        (row["threshold"], row["n"], row["amplitude"], row["retention"]): row
        for row in rows
    }
    examples = [None] * len(rules)
    input_stream_hash = sha256()
    code_hash = sha256()
    cases = 0
    sequences = 0
    codes_seen = 0
    hits = 0
    clears = 0

    process = subprocess.Popen(
        ["node", "--input-type=module", "-e", NODE_SOURCE,
         json.dumps(archive["front"], separators=(",", ":"))],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="strict",
    )
    assert process.stdout is not None
    try:
        for raw_line in process.stdout:
            encoded = raw_line.encode("utf-8")
            input_stream_hash.update(encoded)
            item = json.loads(raw_line)
            required = {"dampingMilli", "voltagePct", "drive", "hitUs", "phases"}
            if set(item) != required:
                raise ValueError("raw readout row has an unexpected structure")
            hit_us = item["hitUs"]
            if hit_us is not None and (not isinstance(hit_us, (int, float)) or
                                       not math.isfinite(hit_us) or hit_us <= 0):
                raise ValueError("raw readout stop time is invalid")
            codes, times, lengths = batch_from_phases(item["phases"])
            for phase, length in enumerate(lengths):
                code_hash.update(struct.pack("<I", int(length)))
                code_hash.update(codes[phase, :length].astype("<u2", copy=False).tobytes())
            cases += 1
            sequences += len(lengths)
            codes_seen += int(lengths.sum())
            if hit_us is None:
                clears += len(lengths)
            else:
                hits += len(lengths)

            for rule_index, (threshold, hold) in enumerate(rules):
                for amplitude in amplitudes:
                    trip, silent, on_time, late = direct_offset_batch(
                        codes, times, lengths, hit_us, threshold, hold,
                        amplitude, retentions, archive["leadUs"],
                    )
                    ambiguous = np.zeros(32, dtype=np.int8)
                    for phase, length in enumerate(lengths):
                        phase_codes = codes[phase, :length]
                        earliest = first_index(phase_codes, threshold, hold, amplitude)
                        latest = first_index(phase_codes, threshold, hold, -amplitude)
                        ambiguous[phase] = int(earliest is not None and latest is None)
                    for retention_index, retention in enumerate(retentions):
                        row = lookup[(threshold, hold, amplitude, float(retention))]
                        if hit_us is None:
                            row["falseAlarm"] += float(trip[:, retention_index].sum())
                        else:
                            row["onTime"] += float(on_time[:, retention_index].sum())
                            row["late"] += float(late[:, retention_index].sum())
                            row["miss"] += float(silent[:, retention_index].sum())
                        row["ambiguous"] += int(ambiguous.sum())
                    first_value = trip[:, 0] if hit_us is None else on_time[:, 0]
                    last_value = trip[:, -1] if hit_us is None else on_time[:, -1]
                    spread = np.abs(first_value - last_value)
                    for phase in range(32):
                        value = float(spread[phase])
                        if examples[rule_index] is None or value > examples[rule_index]["spread"]:
                            examples[rule_index] = {
                                "voltagePct": item["voltagePct"],
                                "dampingMilli": item["dampingMilli"],
                                "drive": item["drive"],
                                "phase": phase,
                                "amplitude": amplitude,
                                "values": [float(trip[phase, i] if hit_us is None
                                                 else on_time[phase, i])
                                           for i in range(len(retentions))],
                                "spread": value,
                                "hit": hit_us is not None,
                            }
    finally:
        if process.stdout is not None:
            process.stdout.close()
    stderr = process.stderr.read() if process.stderr is not None else ""
    returncode = process.wait()
    if returncode:
        raise RuntimeError(f"raw readout subprocess failed ({returncode}): {stderr[-4000:]}")
    if cases != 310 or sequences != 9920:
        raise ValueError(f"raw coverage differs: cases={cases}, sequences={sequences}")
    if hits != archive["hits"] or clears != archive["clears"]:
        raise ValueError(f"raw stop counts differ: hits={hits}, clears={clears}")

    numeric_fields = ("onTime", "late", "miss", "falseAlarm", "ambiguous")
    differences = []
    for computed, saved in zip(rows, archive["rows"], strict=True):
        if (computed["threshold"], computed["n"], computed["amplitude"],
                computed["retention"]) != (saved["threshold"], saved["n"],
                                             saved["amplitude"], saved["retention"]):
            raise ValueError("computed row identity differs from the archive")
        for field in numeric_fields:
            differences.append(abs(float(computed[field]) - float(saved[field])))
    max_row_difference = max(differences, default=0.0)
    if max_row_difference > FLOAT_TOLERANCE:
        raise ValueError(f"noise row difference exceeds tolerance: {max_row_difference}")

    example_differences = []
    identity_fields = ("voltagePct", "dampingMilli", "drive", "phase", "amplitude", "hit")
    for computed, saved in zip(examples, archive["examples"], strict=True):
        if any(computed[field] != saved[field] for field in identity_fields):
            raise ValueError(f"independent example identity differs: {computed} versus {saved}")
        example_differences.append(abs(computed["spread"] - saved["spread"]))
        example_differences.extend(abs(a - b) for a, b in zip(
            computed["values"], saved["values"], strict=True
        ))
    max_example_difference = max(example_differences, default=0.0)
    if max_example_difference > FLOAT_TOLERANCE:
        raise ValueError(f"noise example difference exceeds tolerance: {max_example_difference}")

    return {
        "coverage": {
            "cases": cases,
            "sequences": sequences,
            "rawCodes": codes_seen,
            "rules": len(rules),
            "amplitudes": len(amplitudes),
            "retentions": len(retentions),
            "statisticalRows": len(rows),
            "hits": hits,
            "clears": clears,
        },
        "method": {
            "rawReadout": "Node prepareReadout at 1024 steps per natural period",
            "probability": "direct integer-offset Markov states without comparator-class merging",
            "offsetPrior": "uniform over every integer in [-amplitude, amplitude]",
            "comparisonTolerance": FLOAT_TOLERANCE,
        },
        "comparison": {
            "maxArchivedRowAbsoluteDifference": max_row_difference,
            "maxArchivedExampleAbsoluteDifference": max_example_difference,
            "rowsWithinTolerance": len(rows),
            "examplesWithinTolerance": len(examples),
        },
        "hashes": {
            "rawNdjsonSha256": input_stream_hash.hexdigest(),
            "rawCodesSha256": code_hash.hexdigest(),
        },
        "rows": rows,
        "examples": examples,
        "runtimeSeconds": perf_counter() - started,
    }


def document(result: dict) -> dict:
    return {
        "schema": "pullinlab-noise-independent-v1",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "commands": {
            "write": "python -B validation/noise.py --write",
            "check": "python -B validation/noise.py",
        },
        "sourceSha256": {name: file_sha256(ROOT / name) for name in SOURCE_PATHS},
        "decision": {
            "hypothesis": "An unmerged integer-offset Markov implementation reproduces all archived conditional first-trip statistics.",
            "acceptance": f"All 60 rows and four examples differ by at most {FLOAT_TOLERANCE}.",
            "outcome": "pass",
        },
        "result": result,
        "runMetadata": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "node": subprocess.run(
                ["node", "--version"], cwd=ROOT, check=True,
                text=True, capture_output=True, encoding="utf-8",
            ).stdout.strip(),
            "runtimeSeconds": result["runtimeSeconds"],
        },
        "limitations": [
            "The full holdout cohort is enumerated, so there is no Monte Carlo sampling error within this fixed grid.",
            "The probabilities are conditional on the stated uniform integer offset process and retention values; they are not measured device error rates.",
            "Raw mechanical and analog codes still come from PullInLab prepareReadout, while the noise process and aggregation are independently implemented.",
            "The holdout damping levels, voltage grid, two drives, 32 phases and four alarm rules do not establish performance outside that design space.",
            "No measured MEMS, analog front end, ADC, clock or board data are included.",
        ],
    }


def core(value: dict) -> dict:
    copy = json.loads(json.dumps(value))
    copy.pop("generatedAtUtc", None)
    copy.pop("runMetadata", None)
    copy["result"].pop("runtimeSeconds", None)
    return copy


def compare_reference(saved: dict, current: dict) -> None:
    left = core(saved)
    right = core(current)
    if left["schema"] != right["schema"] or left["commands"] != right["commands"]:
        raise ValueError("noise reference schema or commands differ")
    if left["sourceSha256"] != right["sourceSha256"]:
        raise ValueError("noise reference source hashes differ")
    if left["decision"] != right["decision"] or left["limitations"] != right["limitations"]:
        raise ValueError("noise reference interpretation differs")
    if left["result"]["coverage"] != right["result"]["coverage"]:
        raise ValueError("noise reference coverage differs")
    if left["result"]["method"] != right["result"]["method"]:
        raise ValueError("noise reference method differs")
    if left["result"]["hashes"] != right["result"]["hashes"]:
        raise ValueError("noise reference raw-input hashes differ")
    for group in ("rows", "examples"):
        saved_group = left["result"][group]
        current_group = right["result"][group]
        if len(saved_group) != len(current_group):
            raise ValueError(f"noise reference {group} length differs")
        for old, new in zip(saved_group, current_group, strict=True):
            if old.keys() != new.keys():
                raise ValueError(f"noise reference {group} structure differs")
            for key in old:
                if isinstance(old[key], list):
                    if len(old[key]) != len(new[key]) or any(
                        abs(float(a) - float(b)) > FLOAT_TOLERANCE
                        for a, b in zip(old[key], new[key], strict=True)
                    ):
                        raise ValueError(f"noise reference {group}.{key} differs")
                elif isinstance(old[key], float) or isinstance(new[key], float):
                    if abs(float(old[key]) - float(new[key])) > FLOAT_TOLERANCE:
                        raise ValueError(f"noise reference {group}.{key} differs")
                elif old[key] != new[key]:
                    raise ValueError(f"noise reference {group}.{key} differs")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    archive = read_archive()
    current = document(recompute(archive))
    if args.write:
        REFERENCE.write_text(
            json.dumps(current, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        print(f"wrote {REFERENCE.relative_to(ROOT)}")
    else:
        if not REFERENCE.is_file():
            raise FileNotFoundError("validation/noise-reference.json is absent; run --write")
        saved = json.loads(REFERENCE.read_text(encoding="utf-8"))
        compare_reference(saved, current)
        print("noise independent reference matches")
    print(json.dumps({
        "coverage": current["result"]["coverage"],
        "comparison": current["result"]["comparison"],
        "hashes": current["result"]["hashes"],
        "runtimeSeconds": current["result"]["runtimeSeconds"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"noise validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
