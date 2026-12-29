"""Independently verify the delayed cut-off intervention study.

The open-drive mechanics and analog front end are recomputed with SciPy DOP853.
After switch-off, the homogeneous two-state system is propagated through a
numerical matrix eigendecomposition.  Derivative roots are bracketed and solved
independently, without calling src/cutoff.mjs or copying its atan2 construction.

Run from the repository root.

    python -B validation/cutoff.py --write
    python -B validation/cutoff.py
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
import scipy
from scipy.integrate import solve_ivp
from scipy.optimize import brentq


ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "validation" / "cutoff.json"
REFERENCE = ROOT / "validation" / "cutoff-reference.json"
SOURCE_PATHS = (
    "src/lab.mjs",
    "src/readout.mjs",
    "src/paired.mjs",
    "src/design.mjs",
    "src/noise.mjs",
    "src/cutoff.mjs",
    "validation/cutoff.json",
    "validation/cutoff.py",
    "validation/paired.py",
    "tests/cutoff.test.mjs",
)
DEFAULTS = {
    "voltagePct": 96,
    "dampingMilli": 25,
    "riseCycles": 4,
    "gapUm": 2,
    "areaUm2": 10000,
    "springNpm": 1,
    "frequencyKHz": 100,
    "holdSamples": 2,
}
HOLDOUT_DAMPING = (5, 17, 37, 75, 150)
PHASES = 32
CUT_RATE = 512
PERIODS = 12
STOP = 0.8
FRONT = {"parasiticPct": 25, "bandwidthRatio": 1}
SPECIAL_EXPECTED = {
    "alarmUs": 6.30859375,
    "cutUs": 6.93359375,
    "openHitUs": 7.2578029058,
    "controlledHitUs": 7.696021031,
    "delay0CoastPeak": 0.6212564663,
    "outcomes": ["averted", "coastHit", "lateCommand"],
}


def file_sha256(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def load_archive() -> dict:
    data = json.loads(ARCHIVE.read_text(encoding="utf-8"))
    if set(data) != {"group", "hits", "clears", "rate", "rows"}:
        raise ValueError("validation/cutoff.json has an unexpected top-level structure")
    if data["group"] != "holdout" or data["rate"] != CUT_RATE:
        raise ValueError("cut-off archive has an unexpected group or rate")
    if not isinstance(data["rows"], list) or len(data["rows"]) != 4:
        raise ValueError("cut-off archive must have four rule tables")
    delays = [row["delay"] for row in data["rows"][0]]
    if len(delays) != 10 or any([row["delay"] for row in table] != delays
                                for table in data["rows"]):
        raise ValueError("cut-off archive delay tables differ")
    outcomes = tuple(
        key for key in data["rows"][0][0]
        if key not in ("threshold", "n", "delay", "examples")
    )
    if outcomes != ("noAlarm", "lateCommand", "coastHit", "averted",
                    "quiet", "pending", "unneeded", "induced"):
        raise ValueError("cut-off archive has unexpected outcome keys")
    rules = []
    for table in data["rows"]:
        identity = {(row["threshold"], row["n"]) for row in table}
        if len(identity) != 1:
            raise ValueError("cut-off rule table changes threshold or N")
        rules.append(identity.pop())
        for row in table:
            required = {"threshold", "n", "delay", "examples", *outcomes}
            if set(row) != required:
                raise ValueError("cut-off row has an unexpected structure")
    return data | {"_delays": delays, "_outcomes": outcomes, "_rules": rules}


def solve_open(config: dict, drive: str):
    area = config["areaUm2"] * 1e-12
    gap = config["gapUm"] * 1e-6
    spring = config["springNpm"]
    frequency = config["frequencyKHz"] * 1000
    omega = 2 * math.pi * frequency
    mass = spring / omega**2
    zeta = config["dampingMilli"] / 1000
    damping = 2 * zeta * math.sqrt(mass * spring)
    epsilon = 8.8541878128e-12
    static_pull_in = math.sqrt(8 * spring * gap**3 / (27 * area * epsilon))
    final_voltage = config["voltagePct"] / 100 * static_pull_in
    ramp_seconds = 0 if drive == "step" else config["riseCycles"] / frequency

    def mechanics(time, state):
        displacement, velocity = state
        voltage = final_voltage
        if ramp_seconds and time < ramp_seconds:
            voltage *= time / ramp_seconds
        electrostatic = epsilon * area * voltage**2 / (2 * (gap - displacement) ** 2)
        acceleration = (electrostatic - damping * velocity - spring * displacement) / mass
        return velocity, acceleration

    def stop(_time, state):
        return STOP * gap - state[0]

    stop.terminal = True
    stop.direction = -1
    observation = PERIODS / frequency
    motion = solve_ivp(
        mechanics, (0, observation), (0, 0), method="DOP853",
        rtol=2e-12, atol=(1e-19, 1e-13), max_step=1 / (128 * frequency),
        events=stop, dense_output=True,
    )
    if not motion.success:
        raise RuntimeError(f"mechanical integration failed: {motion.message}")
    hit_seconds = motion.t[-1] if motion.status == 1 else None
    end_seconds = hit_seconds if hit_seconds is not None else observation
    ticks = np.arange(PERIODS * CUT_RATE + 1, dtype=np.float64) / (CUT_RATE * frequency)
    if hit_seconds is not None:
        ticks = ticks[ticks < hit_seconds]
    state = motion.sol(ticks)
    displacement = state[0]
    velocity = state[1]

    cutoff = frequency * FRONT["bandwidthRatio"]

    def front_equation(time, value):
        position = motion.sol(time)[0]
        ratio = gap / (gap - position)
        target = (ratio + FRONT["parasiticPct"] / 100) / (1 + FRONT["parasiticPct"] / 100)
        return (2 * math.pi * cutoff * (target - value[0]),)

    filtered = solve_ivp(
        front_equation, (0, end_seconds), (1,), method="DOP853",
        rtol=2e-11, atol=(1e-13,), max_step=1 / (128 * frequency),
        dense_output=True,
    )
    if not filtered.success:
        raise RuntimeError(f"front-end integration failed: {filtered.message}")
    values = filtered.sol(ticks)[0]
    codes = np.clip(np.floor(1024 * values + 0.5), 0, 8191).astype(np.int16)
    return {
        "motion": motion,
        "frequency": frequency,
        "omega": omega,
        "zeta": zeta,
        "gap": gap,
        "hitSeconds": hit_seconds,
        "ticks": ticks,
        "u": displacement / gap,
        "v": velocity / (gap * omega),
        "codes": codes,
    }


def alarm_tick(codes: np.ndarray, phase: int, threshold: int, hold: int):
    streak = 0
    for clock, code in enumerate(codes[phase::PHASES]):
        if int(code) >= threshold:
            streak += 1
            if streak == hold:
                return clock * PHASES + phase
        else:
            streak = 0
    return None


class FreeSystem:
    """Matrix-exponential state propagation with independently bracketed extrema."""

    def __init__(self, zeta: float):
        matrix = np.array([[0.0, 1.0], [-1.0, -2.0 * zeta]], dtype=np.float64)
        values, vectors = np.linalg.eig(matrix)
        self.values = values
        self.vectors = vectors
        self.inverse = np.linalg.inv(vectors)
        self.beta = math.sqrt(1 - zeta * zeta)

    def evaluator(self, u: float, v: float):
        coefficients = self.inverse @ np.array([u, v], dtype=np.complex128)

        def state(elapsed: float):
            modes = np.exp(self.values * elapsed) * coefficients
            result = self.vectors @ modes
            return float(result[0].real), float(result[1].real)

        return state

    def summarize(self, u: float, v: float, duration: float):
        state = self.evaluator(u, v)
        horizon = min(duration, 2 * math.pi / self.beta + 1e-12)
        grid = np.linspace(0.0, horizon, 97)
        velocities = np.array([state(float(value))[1] for value in grid])
        roots = []
        for index in range(len(grid) - 1):
            left, right = float(grid[index]), float(grid[index + 1])
            a, b = float(velocities[index]), float(velocities[index + 1])
            if a == 0.0:
                roots.append(left)
            elif a * b < 0:
                roots.append(brentq(lambda s: state(s)[1], left, right,
                                    xtol=2e-14, rtol=1e-14))
        if velocities[-1] == 0.0:
            roots.append(horizon)
        points = [0.0]
        for root in roots:
            if root > points[-1] + 1e-11:
                points.append(root)
        if horizon > points[-1] + 1e-11:
            points.append(horizon)
        positions = [state(point)[0] for point in points]
        peak_index = max(range(len(points)), key=lambda index: positions[index])
        peak = max(u, positions[peak_index])
        peak_time = 0.0 if u >= positions[peak_index] else points[peak_index]
        hit = None
        for index in range(len(points) - 1):
            left, right = points[index], points[index + 1]
            a, b = positions[index] - STOP, positions[index + 1] - STOP
            if a >= 0:
                hit = left
                break
            if b >= 0:
                if abs(b) <= 5e-13:
                    hit = right
                else:
                    hit = brentq(lambda s: state(s)[0] - STOP, left, right,
                                 xtol=2e-14, rtol=1e-14)
                break
        return {"hit": hit, "peak": peak, "peakTime": peak_time}


def evaluate_cut(open_result: dict, alarm: int | None, delay: int,
                 free_system: FreeSystem, cache: dict):
    hit_seconds = open_result["hitSeconds"]
    period_us = 1e6 / open_result["frequency"]
    open_hit_us = None if hit_seconds is None else hit_seconds * 1e6
    if alarm is None:
        return {"alarmUs": None, "commandUs": None, "cutUs": None,
                "hitUs": open_hit_us,
                "outcome": "quiet" if hit_seconds is None else "noAlarm"}
    tick = alarm + delay
    alarm_us = alarm / CUT_RATE * period_us
    command_us = tick / CUT_RATE * period_us
    if tick >= len(open_result["ticks"]):
        return {"alarmUs": alarm_us, "commandUs": command_us, "cutUs": None,
                "hitUs": open_hit_us,
                "outcome": "pending" if hit_seconds is None else "lateCommand"}
    if tick not in cache:
        duration = (PERIODS * CUT_RATE - tick) * 2 * math.pi / CUT_RATE
        cache[tick] = free_system.summarize(
            float(open_result["u"][tick]), float(open_result["v"][tick]), duration
        )
    coast = cache[tick]
    controlled_hit_us = None if coast["hit"] is None else (
        command_us + coast["hit"] / (2 * math.pi) * period_us
    )
    if hit_seconds is None:
        outcome = "unneeded" if controlled_hit_us is None else "induced"
    else:
        outcome = "averted" if controlled_hit_us is None else "coastHit"
    return {"alarmUs": alarm_us, "commandUs": command_us, "cutUs": command_us,
            "hitUs": controlled_hit_us, "outcome": outcome,
            "coastPeak": STOP if controlled_hit_us is not None else coast["peak"],
            "coastPeakUs": controlled_hit_us if controlled_hit_us is not None else (
                command_us + coast["peakTime"] / (2 * math.pi) * period_us
            )}


def recompute(archive: dict) -> dict:
    started = perf_counter()
    rules = archive["_rules"]
    delays = archive["_delays"]
    outcomes = archive["_outcomes"]
    rows = [[{
        "threshold": threshold,
        "n": hold,
        "delay": delay,
        **{name: 0 for name in outcomes},
        "examples": {},
    } for delay in delays] for threshold, hold in rules]
    classification_hash = sha256()
    state_hash = sha256()
    hits = 0
    clears = 0
    cases = 0
    classifications = 0
    special = {}
    special_open_hit_us = None

    for damping in HOLDOUT_DAMPING:
        for voltage in range(80, 111):
            for drive in ("step", "ramp"):
                config = DEFAULTS | {"dampingMilli": damping, "voltagePct": voltage}
                open_result = solve_open(config, drive)
                open_hit = open_result["hitSeconds"]
                if damping == 5 and voltage == 98 and drive == "step":
                    special_open_hit_us = open_hit * 1e6
                if open_hit is None:
                    clears += PHASES
                else:
                    hits += PHASES
                cases += 1
                free_system = FreeSystem(open_result["zeta"])
                cache = {}
                alarms = [[alarm_tick(open_result["codes"], phase, threshold, hold)
                           for phase in range(PHASES)] for threshold, hold in rules]
                for rule_index, by_delay in enumerate(rows):
                    for phase in range(PHASES):
                        alarm = alarms[rule_index][phase]
                        for delay_index, row in enumerate(by_delay):
                            trial = evaluate_cut(open_result, alarm, delays[delay_index],
                                                 free_system, cache)
                            outcome = trial["outcome"]
                            row[outcome] += 1
                            if outcome not in row["examples"]:
                                row["examples"][outcome] = {
                                    "drive": drive,
                                    "dampingMilli": damping,
                                    "voltagePct": voltage,
                                    "phase": phase,
                                }
                            classification_hash.update(bytes((rule_index, delay_index,
                                                              phase, outcomes.index(outcome))))
                            classifications += 1
                            if damping == 5 and voltage == 98 and drive == "step" and \
                                    phase == 3 and rule_index == 0 and \
                                    delays[delay_index] in (0, 32, 64):
                                special[str(delays[delay_index])] = trial
                for value in open_result["u"]:
                    state_hash.update(struct.pack("<d", float(value)))
                for value in open_result["v"]:
                    state_hash.update(struct.pack("<d", float(value)))

    if cases != 310 or classifications != 396800:
        raise ValueError(f"cut-off coverage differs: cases={cases}, classes={classifications}")
    if hits != archive["hits"] or clears != archive["clears"]:
        raise ValueError(f"cut-off truth counts differ: hits={hits}, clears={clears}")

    count_difference = 0
    example_mismatches = 0
    for computed_table, saved_table in zip(rows, archive["rows"], strict=True):
        for computed, saved in zip(computed_table, saved_table, strict=True):
            for outcome in outcomes:
                count_difference = max(count_difference,
                                       abs(computed[outcome] - saved[outcome]))
            if computed["examples"] != saved["examples"]:
                example_mismatches += 1
    if count_difference or example_mismatches:
        raise ValueError(
            f"cut-off archive differs: count={count_difference}, examples={example_mismatches}"
        )

    if set(special) != {"0", "32", "64"}:
        raise ValueError("special cut-off comparison is incomplete")
    measured = {
        "alarmUs": special["32"]["alarmUs"],
        "cutUs": special["32"]["cutUs"],
        "openHitUs": special_open_hit_us,
        "controlledHitUs": special["32"]["hitUs"],
        "delay0CoastPeak": special["0"]["coastPeak"],
        "outcomes": [special[str(delay)]["outcome"] for delay in (0, 32, 64)],
    }
    special_differences = {
        key: abs(measured[key] - SPECIAL_EXPECTED[key])
        for key in ("alarmUs", "cutUs", "openHitUs", "controlledHitUs", "delay0CoastPeak")
    }
    if measured["outcomes"] != SPECIAL_EXPECTED["outcomes"]:
        raise ValueError("special cut-off outcomes differ")
    if max(special_differences.values()) > 8e-8:
        raise ValueError(f"special cut-off numeric difference is too large: {special_differences}")

    return {
        "coverage": {
            "cases": cases,
            "phases": PHASES,
            "rules": len(rules),
            "delays": len(delays),
            "classifications": classifications,
            "hits": hits,
            "clears": clears,
        },
        "method": {
            "openDrive": "SI-coordinate SciPy DOP853 with independent event localization",
            "analogFront": "independent continuous-time DOP853 first-order low-pass",
            "postCut": "2x2 linear-system eigendecomposition representing the matrix exponential",
            "eventSearch": "velocity-root bracketing plus Brent displacement crossing search",
            "mechanicalRtol": 2e-12,
            "frontRtol": 2e-11,
            "sampleNodesPerPeriod": CUT_RATE,
        },
        "comparison": {
            "maxOutcomeCountDifference": count_difference,
            "exampleMismatches": example_mismatches,
            "specialAbsoluteDifferences": special_differences,
        },
        "special": {"expected": SPECIAL_EXPECTED, "independent": measured,
                    "trials": special},
        "hashes": {
            "classificationSha256": classification_hash.hexdigest(),
            "independentOpenStateSha256": state_hash.hexdigest(),
        },
        "rows": rows,
        "runtimeSeconds": perf_counter() - started,
    }


def make_document(result: dict) -> dict:
    return {
        "schema": "pullinlab-cutoff-independent-v1",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "commands": {
            "write": "python -B validation/cutoff.py --write",
            "check": "python -B validation/cutoff.py",
        },
        "sourceSha256": {name: file_sha256(ROOT / name) for name in SOURCE_PATHS},
        "result": result,
        "runMetadata": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "runtimeSeconds": result["runtimeSeconds"],
        },
        "limitations": [
            "The mechanical, analog and cut-off trajectories are simulated; no measured MEMS, driver, ADC or board data are used.",
            "The open-drive recomputation uses the same stated parallel-plate, linear-spring and viscous-damping equations but an independent adaptive integrator.",
            "The post-cut model assumes an ideal instantaneous voltage removal with continuous position and velocity and no electrical or actuator switching transient.",
            "Outcome counts cover the fixed held-out grid, four rules, 32 phases and ten command delays and do not establish performance outside that design.",
            "Matrix eigendecomposition and independently bracketed extrema avoid the production atan2 path; near-grazing physical contacts remain tolerance-sensitive.",
        ],
    }


def functional_view(value: dict) -> dict:
    copy = json.loads(json.dumps(value))
    copy.pop("generatedAtUtc", None)
    copy.pop("runMetadata", None)
    copy["result"].pop("runtimeSeconds", None)
    # Dense independent states are useful provenance, while tiny solver-order
    # changes across SciPy platforms must not change the functional verdict.
    copy["result"]["hashes"].pop("independentOpenStateSha256", None)
    return copy


def compare_values(saved, current, path="root") -> None:
    if isinstance(saved, dict) and isinstance(current, dict):
        if saved.keys() != current.keys():
            raise ValueError(f"cut-off reference structure differs at {path}")
        for key in saved:
            compare_values(saved[key], current[key], f"{path}.{key}")
    elif isinstance(saved, list) and isinstance(current, list):
        if len(saved) != len(current):
            raise ValueError(f"cut-off reference length differs at {path}")
        for index, (left, right) in enumerate(zip(saved, current, strict=True)):
            compare_values(left, right, f"{path}[{index}]")
    elif isinstance(saved, float) or isinstance(current, float):
        if abs(float(saved) - float(current)) > 8e-8:
            raise ValueError(f"cut-off reference numeric value differs at {path}")
    elif saved != current:
        raise ValueError(f"cut-off reference value differs at {path}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    archive = load_archive()
    current = make_document(recompute(archive))
    if args.write:
        REFERENCE.write_text(
            json.dumps(current, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        print(f"wrote {REFERENCE.relative_to(ROOT)}")
    else:
        if not REFERENCE.is_file():
            raise FileNotFoundError("validation/cutoff-reference.json is absent; run --write")
        saved = json.loads(REFERENCE.read_text(encoding="utf-8"))
        compare_values(functional_view(saved), functional_view(current))
        print("cut-off independent reference matches")
    print(json.dumps({
        "coverage": current["result"]["coverage"],
        "comparison": current["result"]["comparison"],
        "special": current["result"]["special"]["independent"],
        "hashes": current["result"]["hashes"],
        "runtimeSeconds": current["result"]["runtimeSeconds"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"cut-off validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
