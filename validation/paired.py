"""Independently verify the four-front, all-phase paired readout study.

Run from the repository root with Python 3.11+ and SciPy installed.

    python -B validation/paired.py --write
    python -B validation/paired.py

The first command regenerates validation/paired-reference.json.  The second
recomputes the complete study and fails if its scientific payload differs from
the saved reference.  The JavaScript solver is never called by this script.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from math import pi, sqrt
from pathlib import Path
import platform
import struct
import sys
from time import perf_counter

import numpy as np
import scipy
from scipy.integrate import solve_ivp


ROOT = Path(__file__).resolve().parents[1]
PAIRED_PATH = ROOT / "validation" / "paired.json"
REFERENCE_PATH = ROOT / "validation" / "paired-reference.json"
SOURCE_PATHS = (
    "src/lab.mjs",
    "src/readout.mjs",
    "src/paired.mjs",
    "tools/paired.mjs",
    "validation/study.json",
    "validation/paired.json",
)

PHASES = 32
RESOLUTION = 512
SAMPLE_RATE = 16
TRIP_CODE = 1536
STOP_FRACTION = 0.8
PERIODS = 12
HOLDS = tuple(range(1, 17))
EXPECTED_FRONTS = (
    {"parasiticPct": 0, "bandwidthRatio": 0},
    {"parasiticPct": 25, "bandwidthRatio": 0},
    {"parasiticPct": 0, "bandwidthRatio": 1},
    {"parasiticPct": 25, "bandwidthRatio": 1},
)


def file_sha256(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def load_paired() -> dict:
    data = json.loads(PAIRED_PATH.read_text(encoding="utf8"))
    if set(data) != {"defaults", "fronts", "phases", "traces"}:
        raise ValueError("validation/paired.json has an unexpected top-level structure")
    if data["phases"] != PHASES or data["fronts"] != list(EXPECTED_FRONTS):
        raise ValueError("validation/paired.json has unexpected phase or front settings")
    if len(data["traces"]) != 372:
        raise ValueError("validation/paired.json must contain exactly 372 traces")
    return data


def solve_motion(config: dict, drive: str):
    """Solve displacement in metres and seconds without JavaScript state."""
    area = config["areaUm2"] * 1e-12
    gap = config["gapUm"] * 1e-6
    spring = config["springNpm"]
    frequency = config["frequencyKHz"] * 1000
    mass = spring / (2 * pi * frequency) ** 2
    damping = 2 * config["dampingMilli"] / 1000 * sqrt(mass * spring)
    epsilon = 8.8541878128e-12
    static_pull_in = sqrt(8 * spring * gap**3 / (27 * area * epsilon))
    final_voltage = config["voltagePct"] / 100 * static_pull_in
    ramp_seconds = 0 if drive == "step" else config["riseCycles"] / frequency

    def equation(time, state):
        displacement, velocity = state
        voltage = final_voltage
        if ramp_seconds and time < ramp_seconds:
            voltage *= time / ramp_seconds
        electrostatic = epsilon * area * voltage**2 / (2 * (gap - displacement) ** 2)
        acceleration = (electrostatic - damping * velocity - spring * displacement) / mass
        return velocity, acceleration

    def stop(_time, state):
        return STOP_FRACTION * gap - state[0]

    stop.terminal = True
    stop.direction = -1
    solution = solve_ivp(
        equation,
        (0, PERIODS / frequency),
        (0, 0),
        method="DOP853",
        rtol=2e-12,
        atol=(1e-19, 1e-13),
        max_step=1 / (64 * frequency),
        events=stop,
        dense_output=True,
    )
    if not solution.success:
        raise RuntimeError(f"mechanical integration failed: {solution.message}")
    hit_seconds = solution.t[-1] if solution.status == 1 else None
    end_seconds = hit_seconds if hit_seconds is not None else PERIODS / frequency
    ticks = np.arange(PERIODS * RESOLUTION + 1, dtype=np.float64) / (RESOLUTION * frequency)
    if hit_seconds is not None:
        ticks = ticks[ticks < hit_seconds]
    displacement = solution.sol(ticks)[0]
    ratio = gap / (gap - displacement)
    return solution, gap, frequency, hit_seconds, end_seconds, ticks, ratio


def solve_fronts(config: dict, drive: str):
    """Return independently integrated codes for all four front ends."""
    solution, gap, frequency, hit_seconds, end_seconds, ticks, ratio = solve_motion(config, drive)
    cp_ratio = (ratio + 0.25) / 1.25
    cutoff = frequency

    def filter_equation(time, state):
        displacement = solution.sol(time)[0]
        target = gap / (gap - displacement)
        return (
            2 * pi * cutoff * (target - state[0]),
            2 * pi * cutoff * ((target + 0.25) / 1.25 - state[1]),
        )

    filtered = solve_ivp(
        filter_equation,
        (0, end_seconds),
        (1, 1),
        method="DOP853",
        rtol=2e-11,
        atol=(1e-13, 1e-13),
        max_step=1 / (64 * frequency),
        dense_output=True,
    )
    if not filtered.success:
        raise RuntimeError(f"front-end integration failed: {filtered.message}")
    poles = filtered.sol(ticks)
    values = (ratio, cp_ratio, poles[0], poles[1])
    codes = tuple(np.clip(np.floor(1024 * value + 0.5), 0, 8191).astype("<u2") for value in values)
    return None if hit_seconds is None else hit_seconds * 1e6, ticks, codes


def record_runs(codes: np.ndarray) -> list[int]:
    """Encode every run that establishes a new maximum, capped at N=16."""
    result: list[int] = []
    high = 0
    best = 0
    for index in range(len(codes) + 1):
        if index < len(codes) and int(codes[index]) >= TRIP_CODE:
            high += 1
            continue
        if high > best:
            best = min(16, high)
            result.extend((index - high, best))
            if best == 16:
                break
        high = 0
    return result


def phase_ranges(codes: np.ndarray) -> tuple[list[list[int]], list[list[int]]]:
    """Return compressed phase ranges and the expanded run list for every phase."""
    groups: list[list[int]] = []
    expanded: list[list[int]] = []
    previous = None
    for phase in range(PHASES):
        runs = record_runs(codes[phase::PHASES])
        expanded.append(runs)
        if runs != previous:
            groups.append([phase, *runs])
            previous = runs
    return groups, expanded


def first_alarm_us(runs: list[int], phase: int, hold: int, period_us: float):
    for index in range(0, len(runs), 2):
        start, length = runs[index : index + 2]
        if length >= hold:
            return (start + hold - 1 + phase / PHASES) / SAMPLE_RATE * period_us
    return None


def classify(hit: bool, baseline, trial) -> str:
    if baseline is None and trial is not None:
        return "rescued" if hit else "newFalse"
    if baseline is not None and trial is None:
        return "newMiss" if hit else "suppressed"
    if hit and trial is not None and trial != baseline:
        return "later" if trial > baseline else "earlier"
    return "same"


def empty_stats() -> dict:
    return {
        "misses": 0,
        "falseAlarms": 0,
        "newMiss": 0,
        "rescued": 0,
        "newFalse": 0,
        "suppressed": 0,
        "later": 0,
        "earlier": 0,
        "same": 0,
        "sharedHits": 0,
        "delayUs": 0.0,
    }


def scientific_payload(data: dict) -> dict:
    started = perf_counter()
    global_codes = sha256()
    global_alarms = sha256()
    trace_records = []
    stats = {hold: [empty_stats() for _ in EXPECTED_FRONTS] for hold in HOLDS}
    hit_rows = {hold: 0 for hold in HOLDS}
    clear_rows = {hold: 0 for hold in HOLDS}
    total_clock_codes = 0
    max_stop_delta_us = 0.0

    for trace_index, stored in enumerate(data["traces"]):
        required = {"voltagePct", "dampingMilli", "drive", "hitUs", "ranges"}
        if set(stored) != required:
            raise ValueError(f"trace {trace_index} has an unexpected structure")
        config = {
            **data["defaults"],
            "voltagePct": stored["voltagePct"],
            "dampingMilli": stored["dampingMilli"],
        }
        drive = stored["drive"]
        if drive not in ("step", "ramp"):
            raise ValueError(f"trace {trace_index} has an invalid drive")
        hit_us, ticks, codes_by_front = solve_fronts(config, drive)
        stored_hit = stored["hitUs"]
        if (hit_us is None) != (stored_hit is None):
            raise ValueError(f"trace {trace_index} stop decision differs")
        if hit_us is not None:
            delta = abs(hit_us - stored_hit)
            max_stop_delta_us = max(max_stop_delta_us, delta)
            if delta > 1e-5:
                raise ValueError(f"trace {trace_index} stop time differs by {delta} us")

        independent_ranges = []
        all_runs = []
        trace_code_hash = sha256()
        for front_index, codes in enumerate(codes_by_front):
            groups, expanded = phase_ranges(codes)
            if groups != stored["ranges"][front_index]:
                raise ValueError(
                    f"trace {trace_index} front {front_index} compressed runs differ"
                )
            independent_ranges.append(groups)
            all_runs.append(expanded)
            raw = codes.tobytes(order="C")
            trace_code_hash.update(raw)
            global_codes.update(raw)
            total_clock_codes += len(codes)

        period_us = 1000 / config["frequencyKHz"]
        alarm_matrix = []
        hit = hit_us is not None
        for hold in HOLDS:
            hold_matrix = []
            for phase in range(PHASES):
                times = [
                    first_alarm_us(all_runs[front][phase], phase, hold, period_us)
                    for front in range(len(EXPECTED_FRONTS))
                ]
                hold_matrix.append(times)
                if hit:
                    hit_rows[hold] += 1
                else:
                    clear_rows[hold] += 1
                for front, alarm in enumerate(times):
                    front_stats = stats[hold][front]
                    if hit and alarm is None:
                        front_stats["misses"] += 1
                    if not hit and alarm is not None:
                        front_stats["falseAlarms"] += 1
                    front_stats[classify(hit, times[0], alarm)] += 1
                    if hit and alarm is not None and times[0] is not None:
                        front_stats["sharedHits"] += 1
                        front_stats["delayUs"] += alarm - times[0]
            alarm_matrix.append(hold_matrix)
        alarm_bytes = json.dumps(alarm_matrix, separators=(",", ":"), allow_nan=False).encode()
        global_alarms.update(alarm_bytes)
        trace_records.append(
            {
                "voltagePct": stored["voltagePct"],
                "dampingMilli": stored["dampingMilli"],
                "drive": drive,
                "hitUs": hit_us,
                "clockTicks": len(ticks),
                "codesSha256": trace_code_hash.hexdigest(),
                "firstAlarmsSha256": sha256(alarm_bytes).hexdigest(),
                "compressedRangesSha256": sha256(
                    json.dumps(independent_ranges, separators=(",", ":")).encode()
                ).hexdigest(),
            }
        )

    summaries = []
    for hold in HOLDS:
        finalized = []
        for item in stats[hold]:
            if item["sharedHits"]:
                mean_delay = item["delayUs"] / item["sharedHits"]
            else:
                mean_delay = None
            final = {key: value for key, value in item.items() if key != "delayUs"}
            final["meanDelayUs"] = mean_delay
            finalized.append(final)
        summaries.append(
            {
                "n": hold,
                "hits": hit_rows[hold],
                "clears": clear_rows[hold],
                "stats": finalized,
            }
        )

    n4_both = summaries[3]["stats"][3]
    expected_n4 = {
        "newMiss": 3434,
        "suppressed": 608,
        "sharedHits": 1504,
        "meanDelayUs": 3.0406416223404253,
    }
    for key, expected in expected_n4.items():
        actual = n4_both[key]
        tolerance = 1e-12 if isinstance(expected, float) else 0
        if abs(actual - expected) > tolerance:
            raise ValueError(f"N=4 both-front {key} is {actual}, expected {expected}")

    elapsed = perf_counter() - started
    return {
        "coverage": {
            "traces": len(data["traces"]),
            "fronts": len(EXPECTED_FRONTS),
            "phases": PHASES,
            "holdSettings": len(HOLDS),
            "sequences": len(data["traces"]) * len(EXPECTED_FRONTS) * PHASES,
            "tracePhaseHoldVerdicts": len(data["traces"])
            * len(EXPECTED_FRONTS)
            * PHASES
            * len(HOLDS),
            "clockCodes": total_clock_codes,
        },
        "method": {
            "mechanics": "SI-coordinate scipy.integrate.solve_ivp DOP853",
            "mechanicalRtol": 2e-12,
            "mechanicalAtol": [1e-19, 1e-13],
            "mechanicalMaxStepPeriods": 1 / 64,
            "frontEnd": "independent continuous-time two-state low-pass DOP853",
            "frontRtol": 2e-11,
            "frontAtol": [1e-13, 1e-13],
            "frontMaxStepPeriods": 1 / 64,
            "sampleResolutionPerPeriod": RESOLUTION,
            "tripCode": TRIP_CODE,
        },
        "comparison": {
            "compressedRangeMismatches": 0,
            "maxStopTimeDeltaUs": max_stop_delta_us,
            "n4Both": {key: n4_both[key] for key in expected_n4},
        },
        "hashes": {
            "allIndependentCodesSha256": global_codes.hexdigest(),
            "allFirstAlarmsSha256": global_alarms.hexdigest(),
        },
        "summaries": summaries,
        "traces": trace_records,
        "measuredRuntimeSeconds": elapsed,
    }


def build_document(payload: dict) -> dict:
    return {
        "schema": "pullinlab-paired-reference-v1",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "recomputeCommand": "python -B validation/paired.py",
        "writeCommand": "python -B validation/paired.py --write",
        "environment": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "platform": platform.platform(),
        },
        "sourceSha256": {name: file_sha256(ROOT / name) for name in SOURCE_PATHS},
        "limitations": [
            "All trajectories and front-end samples are simulated; no measured MEMS or board data are used.",
            "The independent mechanics use the same stated parallel-plate, linear-spring and viscous-damping equations.",
            "The front-end check covers fixed capacitance and a first-order pole only; it excludes noise, jitter, gain error and extra ADC delay.",
            "The 32 phases, 372 traces and N=1..16 settings are a fixed grid, not a device failure probability.",
            "Exact compressed-run agreement is sensitive to integer ADC thresholds; stop times are compared with a 1e-5 us tolerance.",
        ],
        "result": payload,
    }


def comparable(document: dict) -> dict:
    """Remove run-specific metadata while retaining scientific evidence."""
    result = json.loads(json.dumps(document["result"]))
    result.pop("measuredRuntimeSeconds", None)
    return {
        "schema": document["schema"],
        "recomputeCommand": document["recomputeCommand"],
        "writeCommand": document["writeCommand"],
        "sourceSha256": document["sourceSha256"],
        "limitations": document["limitations"],
        "result": result,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--write",
        action="store_true",
        help="replace validation/paired-reference.json with the verified result",
    )
    args = parser.parse_args()
    data = load_paired()
    document = build_document(scientific_payload(data))
    if args.write:
        REFERENCE_PATH.write_text(
            json.dumps(document, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
        )
        print(f"wrote {REFERENCE_PATH.relative_to(ROOT)}")
    else:
        if not REFERENCE_PATH.is_file():
            raise FileNotFoundError(
                "validation/paired-reference.json is absent; run with --write first"
            )
        saved = json.loads(REFERENCE_PATH.read_text(encoding="utf8"))
        if comparable(saved) != comparable(document):
            raise ValueError("paired-reference.json differs from the independent recomputation")
        print("paired independent reference matches")
    result = document["result"]
    print(
        json.dumps(
            {
                "coverage": result["coverage"],
                "comparison": result["comparison"],
                "hashes": result["hashes"],
                "runtimeSeconds": result["measuredRuntimeSeconds"],
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"paired validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
