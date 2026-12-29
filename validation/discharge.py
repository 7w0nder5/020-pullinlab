"""Independently verify the finite resistor-discharge study.

The pre-cut mechanics and sensing path reuse the independent SciPy
implementation in validation/cutoff.py.  After the cut, a temporary C++17
program solves the dimensionless charge, displacement and velocity equations
with direct-charge RK4.  Selected paths are refined independently with SciPy
DOP853.  This script never imports or executes src/discharge.mjs.

Run from the repository root.

    python -B validation/discharge.py --write
    python -B validation/discharge.py
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import importlib.util
import json
import math
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
from time import perf_counter

import numpy as np
import scipy
from scipy.integrate import solve_ivp


ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "validation" / "discharge.json"
REFERENCE = ROOT / "validation" / "discharge-reference.json"
SOURCE_PATHS = (
    "src/lab.mjs",
    "src/readout.mjs",
    "src/paired.mjs",
    "src/design.mjs",
    "src/noise.mjs",
    "src/cutoff.mjs",
    "src/discharge.mjs",
    "validation/cutoff.py",
    "validation/cutoff-reference.json",
    "validation/discharge.json",
    "validation/discharge.py",
    "tests/discharge.test.mjs",
)
RC_TICKS = (4, 8, 16, 32, 64, 128, 256, 512)
SHUNT_PCT = (0, 25, 100)
CUT_RATE = 512
PERIODS = 12
STOP = 0.8
TWO_PI = 2 * math.pi
FIELD_SCALE = 4 / 27
FLAG_COUNT = 98_976

CXX_SOURCE = r'''#include <algorithm>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <vector>

constexpr double PI = 3.141592653589793238462643383279502884;
constexpr double STOP = 0.8;
constexpr double FIELD = 4.0 / 27.0;
const int RC[8] = {4, 8, 16, 32, 64, 128, 256, 512};
const int SHUNT[3] = {0, 25, 100};

struct Cut { double u, v, zeta, duration, voltage; };
struct State { double u, v, q; };

State slope(const State& x, double zeta, double p, double tau) {
  const double gap = 1.0 - x.u;
  const double den = 1.0 + p * gap;
  const double field = x.q / den;
  return {x.v, FIELD * field * field - x.u - 2.0 * zeta * x.v,
          -x.q * gap / (tau * den)};
}

State add(const State& x, const State& k, double scale) {
  return {x.u + scale * k.u, x.v + scale * k.v, x.q + scale * k.q};
}

State step(const State& x, double dt, double zeta, double p, double tau) {
  const State a = slope(x, zeta, p, tau);
  const State b = slope(add(x, a, dt / 2), zeta, p, tau);
  const State c = slope(add(x, b, dt / 2), zeta, p, tau);
  const State d = slope(add(x, c, dt), zeta, p, tau);
  return {x.u + dt * (a.u + 2*b.u + 2*c.u + d.u) / 6,
          x.v + dt * (a.v + 2*b.v + 2*c.v + d.v) / 6,
          x.q + dt * (a.q + 2*b.q + 2*c.q + d.q) / 6};
}

bool hits(const Cut& cut, int rc, int shunt) {
  const double p = shunt / 100.0;
  const double tau = 2 * PI * rc / 512.0;
  const double q0 = cut.voltage * (1.0 / (1.0 - cut.u) + p);
  State x{cut.u, cut.v, q0};
  const double nominal = std::min(2 * PI / 4096.0, tau / 48.0);
  double time = 0;
  while (time < cut.duration) {
    const double gap = 1.0 - x.u;
    const double den = 1.0 + p * gap;
    const double energy = (x.u*x.u + x.v*x.v) / 2 + FIELD*x.q*x.q*gap/den;
    if (energy < STOP*STOP/2 - 1e-10) return false;
    const double dt = std::min(nominal, cut.duration - time);
    x = step(x, dt, cut.zeta, p, tau);
    time += dt;
    if (!std::isfinite(x.u + x.v + x.q)) {
      std::cerr << "non-finite discharge state\n";
      std::exit(3);
    }
    if (x.u >= STOP) return true;
  }
  return false;
}

int main(int argc, char** argv) {
  if (argc != 3) return 2;
  std::ifstream input(argv[1]);
  std::ofstream output(argv[2], std::ios::binary);
  if (!input || !output) return 2;
  std::vector<Cut> cuts;
  Cut value{};
  while (input >> value.u >> value.v >> value.zeta >> value.duration >> value.voltage)
    cuts.push_back(value);
  if (cuts.size() != 4124) return 4;
  for (const Cut& cut : cuts) {
    for (int p : SHUNT) for (int rc : RC) {
      const unsigned char flag = hits(cut, rc, p) ? 1 : 0;
      output.write(reinterpret_cast<const char*>(&flag), 1);
    }
  }
  return output ? 0 : 5;
}
'''


def load_cutoff_module():
    path = ROOT / "validation" / "cutoff.py"
    spec = importlib.util.spec_from_file_location("pullinlab_cutoff_reference", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("cannot load validation/cutoff.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


CUTOFF = load_cutoff_module()


def file_sha256(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def load_archive() -> dict:
    data = json.loads(ARCHIVE.read_text(encoding="utf-8"))
    if set(data) != {"rule", "delay", "cuts", "unchanged", "rows"}:
        raise ValueError("validation/discharge.json has an unexpected top-level structure")
    if data["rule"] != 0 or data["delay"] != 32:
        raise ValueError("discharge archive has an unexpected rule or delay")
    if data["cuts"] != 4124 or data["unchanged"] != 5796:
        raise ValueError("discharge archive has unexpected cut coverage")
    if len(data["rows"]) != len(SHUNT_PCT):
        raise ValueError("discharge archive has an unexpected shunt grid")
    outcomes = ("stillAvoided", "lost", "recovered", "bothHit", "clearHit", "clearSafe")
    for shunt, table in zip(SHUNT_PCT, data["rows"], strict=True):
        if len(table) != len(RC_TICKS):
            raise ValueError("discharge archive has an unexpected RC grid")
        for rc, row in zip(RC_TICKS, table, strict=True):
            required = {"rcTicks", "shuntPct", *outcomes, "examples"}
            if set(row) != required or row["rcTicks"] != rc or row["shuntPct"] != shunt:
                raise ValueError("discharge archive row structure or order differs")
    return data | {"_outcomes": outcomes}


@dataclass(frozen=True)
class Cut:
    damping_milli: int
    voltage_pct: int
    drive: str
    phase: int
    tick: int
    period_us: float
    zeta: float
    u: float
    v: float
    duration: float
    open_hit: bool
    ideal_hit: bool


def gather_cuts() -> list[Cut]:
    cutoff_archive = CUTOFF.load_archive()
    threshold, hold = cutoff_archive["_rules"][0]
    if (threshold, hold) != (1504, 1):
        raise ValueError("cut-off rule 0 is not threshold 1504, N=1")
    cuts: list[Cut] = []
    for damping in CUTOFF.HOLDOUT_DAMPING:
        for voltage in range(80, 111):
            for drive in ("step", "ramp"):
                config = CUTOFF.DEFAULTS | {
                    "dampingMilli": damping,
                    "voltagePct": voltage,
                }
                opened = CUTOFF.solve_open(config, drive)
                free = CUTOFF.FreeSystem(opened["zeta"])
                cache = {}
                for phase in range(CUTOFF.PHASES):
                    alarm = CUTOFF.alarm_tick(opened["codes"], phase, threshold, hold)
                    if alarm is None:
                        continue
                    tick = alarm + 32
                    if tick >= len(opened["ticks"]):
                        continue
                    ideal = CUTOFF.evaluate_cut(opened, alarm, 32, free, cache)
                    cuts.append(Cut(
                        damping, voltage, drive, phase, tick,
                        1e6 / opened["frequency"], opened["zeta"],
                        float(opened["u"][tick]), float(opened["v"][tick]),
                        (PERIODS * CUT_RATE - tick) * TWO_PI / CUT_RATE,
                        opened["hitSeconds"] is not None,
                        ideal["hitUs"] is not None,
                    ))
    if len(cuts) != 4124:
        raise ValueError(f"independent cut count is {len(cuts)}, expected 4124")
    return cuts


def compile_and_run(cuts: list[Cut], cxx: str):
    executable = shutil.which(cxx)
    if executable is None and Path(cxx).is_file():
        executable = str(Path(cxx).resolve())
    if executable is None:
        raise FileNotFoundError(f"C++ compiler not found: {cxx}")
    with tempfile.TemporaryDirectory(prefix="pullinlab-discharge-") as temp_name:
        temp = Path(temp_name)
        source = temp / "discharge_ref.cpp"
        inputs = temp / "cuts.txt"
        output = temp / "flags.bin"
        binary = temp / ("discharge_ref.exe" if os.name == "nt" else "discharge_ref")
        source.write_text(CXX_SOURCE, encoding="utf-8", newline="\n")
        with inputs.open("w", encoding="ascii", newline="\n") as stream:
            for item in cuts:
                voltage = item.voltage_pct / 100 * (
                    1 if item.drive == "step" else
                    min(1, (item.tick / CUT_RATE) / CUTOFF.DEFAULTS["riseCycles"])
                )
                stream.write(
                    f"{item.u:.17g} {item.v:.17g} {item.zeta:.17g} "
                    f"{item.duration:.17g} {voltage:.17g}\n"
                )
        build = subprocess.run(
            [executable, "-std=c++17", "-O3", str(source), "-o", str(binary)],
            cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        if build.returncode:
            raise RuntimeError(f"independent C++ build failed: {build.stderr[-4000:]}")
        run = subprocess.run(
            [str(binary), str(inputs), str(output)], cwd=ROOT,
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        if run.returncode:
            raise RuntimeError(f"independent C++ run failed ({run.returncode}): {run.stderr[-4000:]}")
        stream = output.read_bytes()
        if len(stream) != FLAG_COUNT or set(stream) - {0, 1}:
            raise ValueError("independent C++ flag stream has an unexpected shape or value")
        version = subprocess.run(
            [executable, "--version"], capture_output=True, text=True,
            encoding="utf-8", errors="replace",
        ).stdout.splitlines()[0]
    return np.frombuffer(stream, dtype=np.uint8).reshape(len(cuts), 24), stream, version


def summarize_flags(cuts: list[Cut], archive: dict, cxx: str):
    outcomes = archive["_outcomes"]
    rows = [[{
        "rcTicks": rc,
        "shuntPct": shunt,
        **{name: 0 for name in outcomes},
        "examples": {},
    } for rc in RC_TICKS] for shunt in SHUNT_PCT]
    matrix, stream, compiler = compile_and_run(cuts, cxx)
    for shunt_index, shunt in enumerate(SHUNT_PCT):
        for rc_index, rc in enumerate(RC_TICKS):
            flags = matrix[:, shunt_index * len(RC_TICKS) + rc_index]
            row = rows[shunt_index][rc_index]
            for item, hit in zip(cuts, flags, strict=True):
                if item.open_hit:
                    outcome = "bothHit" if item.ideal_hit and hit else \
                        "recovered" if item.ideal_hit else \
                        "lost" if hit else "stillAvoided"
                else:
                    outcome = "clearHit" if hit else "clearSafe"
                row[outcome] += 1
                row["examples"].setdefault(outcome, {
                    "dampingMilli": item.damping_milli,
                    "voltagePct": item.voltage_pct,
                    "drive": item.drive,
                    "phase": item.phase,
                })
    if matrix.shape != (4124, 24) or len(stream) != FLAG_COUNT:
        raise ValueError(f"discharge flag shape differs: {matrix.shape}, {len(stream)}")
    max_count_difference = 0
    example_mismatches = 0
    for actual_table, saved_table in zip(rows, archive["rows"], strict=True):
        for actual, saved in zip(actual_table, saved_table, strict=True):
            for name in outcomes:
                max_count_difference = max(max_count_difference, abs(actual[name] - saved[name]))
            if actual["examples"] != saved["examples"]:
                example_mismatches += 1
    if max_count_difference or example_mismatches:
        raise ValueError(
            f"discharge archive differs: count={max_count_difference}, examples={example_mismatches}"
        )
    return rows, stream, compiler, {
        "maxOutcomeCountDifference": max_count_difference,
        "exampleMismatches": example_mismatches,
    }


def detailed_run(item: Cut, shunt_pct: int, rc_ticks: int) -> dict:
    """High-accuracy single-trace solve with contact, peak and energy checks."""
    p = shunt_pct / 100
    tau = TWO_PI * rc_ticks / CUT_RATE
    voltage = item.voltage_pct / 100 * (
        1 if item.drive == "step" else min(1, (item.tick / CUT_RATE) / CUTOFF.DEFAULTS["riseCycles"])
    )
    q0 = voltage * (1 / (1 - item.u) + p)
    energy0 = (item.u * item.u + item.v * item.v) / 2 + FIELD_SCALE * q0 * voltage

    def equation(_time, state):
        u, v, q, mechanical_loss, resistor_loss = state
        gap = 1 - u
        denominator = 1 + p * gap
        field = q / denominator
        terminal_voltage = field * gap
        return (
            v,
            FIELD_SCALE * field * field - u - 2 * item.zeta * v,
            -q * gap / (tau * denominator),
            2 * item.zeta * v * v,
            2 * FIELD_SCALE * terminal_voltage * terminal_voltage / tau,
        )

    def contact(_time, state):
        return STOP - state[0]

    contact.terminal = True
    contact.direction = -1

    def turning(_time, state):
        return state[1]

    turning.terminal = False
    turning.direction = -1

    result = solve_ivp(
        equation, (0, item.duration), (item.u, item.v, q0, 0, 0),
        method="DOP853", rtol=2e-12, atol=(1e-13, 1e-13, 1e-14, 1e-14, 1e-14),
        max_step=min(TWO_PI / 256, tau / 8), events=(contact, turning), dense_output=True,
    )
    if not result.success:
        raise RuntimeError(f"detailed discharge integration failed: {result.message}")
    end = float(result.t[-1])
    peak_times = [0.0, end]
    peak_times.extend(float(value) for value in result.t_events[1] if 0 < value < end)
    peak_states = result.sol(np.array(peak_times, dtype=np.float64))
    peak_index = int(np.argmax(peak_states[0]))
    peak = float(peak_states[0, peak_index])
    peak_time = peak_times[peak_index]
    final = result.sol(end)
    gap = 1 - final[0]
    denominator = 1 + p * gap
    electric = FIELD_SCALE * final[2] * final[2] * gap / denominator
    balance = (final[0] ** 2 + final[1] ** 2) / 2 + electric + final[3] + final[4] - energy0
    cut_us = item.tick / CUT_RATE * item.period_us
    hit_us = None if result.status != 1 else cut_us + end / TWO_PI * item.period_us
    return {
        "cutTick": item.tick,
        "rcTicks": rc_ticks,
        "shuntPct": shunt_pct,
        "cutUs": cut_us,
        "hitUs": hit_us,
        "peak": STOP if hit_us is not None else peak,
        "peakUs": hit_us if hit_us is not None else cut_us + peak_time / TWO_PI * item.period_us,
        "initialChargeNormalized": q0,
        "finalChargeNormalized": float(final[2]),
        "mechanicalDissipation": float(final[3]),
        "resistorDissipation": float(final[4]),
        "energyBalance": float(balance),
    }


def special_checks() -> dict:
    config = CUTOFF.DEFAULTS | {"dampingMilli": 5, "voltagePct": 98}
    opened = CUTOFF.solve_open(config, "step")
    threshold, hold = CUTOFF.load_archive()["_rules"][0]
    alarm = CUTOFF.alarm_tick(opened["codes"], 3, threshold, hold)
    if alarm is None:
        raise ValueError("special discharge alarm is absent")
    runs = []
    for delay in (0, 16):
        tick = alarm + delay
        item = Cut(
            5, 98, "step", 3, tick, 1e6 / opened["frequency"], opened["zeta"],
            float(opened["u"][tick]), float(opened["v"][tick]),
            (PERIODS * CUT_RATE - tick) * TWO_PI / CUT_RATE,
            opened["hitSeconds"] is not None, False,
        )
        for rc in (4, 16, 32, 64):
            runs.append(detailed_run(item, 25, rc))
    expected_delay0 = {4: False, 16: False, 32: False, 64: True}
    for run in runs:
        if run["cutTick"] == alarm:
            expected = expected_delay0[run["rcTicks"]]
            if (run["hitUs"] is not None) != expected:
                raise ValueError(f"special delay-0 hit flag differs for RC {run['rcTicks']}")
        if abs(run["energyBalance"]) > 2e-9:
            raise ValueError(f"special energy balance differs for {run['cutTick']}/{run['rcTicks']}")
    return {
        "source": {
            "voltagePct": 98, "dampingMilli": 5, "drive": "step", "phase": 3,
            "threshold": threshold, "n": hold, "alarmTick": alarm,
        },
        "runs": runs,
        "maxAbsoluteEnergyBalance": max(abs(run["energyBalance"]) for run in runs),
    }


def recompute(archive: dict, cxx: str) -> dict:
    started = perf_counter()
    cuts = gather_cuts()
    rows, stream, compiler, comparison = summarize_flags(cuts, archive, cxx)
    special = special_checks()
    return {
        "coverage": {
            "holdoutCases": 310,
            "actualCuts": len(cuts),
            "settings": len(RC_TICKS) * len(SHUNT_PCT),
            "flags": len(stream),
            "flagValues": [0, 1],
        },
        "method": {
            "preCut": "validation/cutoff.py independent SciPy DOP853 mechanics and analog front end",
            "postCut": "temporary C++17 RK4 on direct charge, displacement and velocity states",
            "contact": "direct STOP crossing with a conservative energy upper-bound early exit",
            "postCutStep": "min(2*pi/4096, tau/48)",
            "memoryStrategy": "one C++ state per cut-setting pair plus a 98,976-byte flag stream; no joint discontinuous solve_ivp state",
            "special": "single-trajectory DOP853 with event localization and charge-energy balance",
            "specialRelativeTolerance": 2e-12,
        },
        "comparison": comparison,
        "flagStreamSha256": sha256(stream).hexdigest(),
        "rows": rows,
        "special": special,
        "compiler": compiler,
        "runtimeSeconds": perf_counter() - started,
    }


def make_document(result: dict) -> dict:
    return {
        "schema": "pullinlab-discharge-independent-v1",
        "generatedAtUtc": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "commands": {
            "write": "python -B validation/discharge.py --write",
            "check": "python -B validation/discharge.py",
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
            "All trajectories and electrical states are simulated; no measured MEMS, driver, resistor, ADC or board data are used.",
            "The pre-cut path reuses validation/cutoff.py and therefore shares its stated parallel-plate and analog-front assumptions.",
            "The same passive resistor topology is integrated in direct charge coordinates with fixed-step RK4 for the grid and adaptive DOP853 for eight detailed paths.",
            "The 98,976 flags exhaust the fixed held-out grid and 24 stored load settings but do not establish behavior outside that design.",
            "Near-grazing contact flags remain sensitive to numerical tolerance; special paths add refinement and energy-balance evidence.",
        ],
    }


def functional_view(value: dict) -> dict:
    copy = json.loads(json.dumps(value))
    copy.pop("generatedAtUtc", None)
    copy.pop("runMetadata", None)
    copy["result"].pop("runtimeSeconds", None)
    copy["result"].pop("compiler", None)
    return copy


def compare_values(saved, current, path="root") -> None:
    if isinstance(saved, dict) and isinstance(current, dict):
        if saved.keys() != current.keys():
            raise ValueError(f"discharge reference structure differs at {path}")
        for key in saved:
            compare_values(saved[key], current[key], f"{path}.{key}")
    elif isinstance(saved, list) and isinstance(current, list):
        if len(saved) != len(current):
            raise ValueError(f"discharge reference length differs at {path}")
        for index, (left, right) in enumerate(zip(saved, current, strict=True)):
            compare_values(left, right, f"{path}[{index}]")
    elif isinstance(saved, float) or isinstance(current, float):
        if abs(float(saved) - float(current)) > 2e-8:
            raise ValueError(f"discharge reference numeric value differs at {path}")
    elif saved != current:
        raise ValueError(f"discharge reference value differs at {path}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--cxx", default="g++",
                        help="C++17 compiler name on PATH or an explicit path")
    args = parser.parse_args()
    archive = load_archive()
    current = make_document(recompute(archive, args.cxx))
    if args.write:
        REFERENCE.write_text(
            json.dumps(current, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )
        print(f"wrote {REFERENCE.relative_to(ROOT)}")
    else:
        if not REFERENCE.is_file():
            raise FileNotFoundError("validation/discharge-reference.json is absent; run --write")
        saved = json.loads(REFERENCE.read_text(encoding="utf-8"))
        compare_values(functional_view(saved), functional_view(current))
        print("discharge independent reference matches")
    result = current["result"]
    print(json.dumps({
        "coverage": result["coverage"],
        "comparison": result["comparison"],
        "flagStreamSha256": result["flagStreamSha256"],
        "special": result["special"],
        "runtimeSeconds": result["runtimeSeconds"],
    }, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"discharge validation failed: {error}", file=sys.stderr)
        raise SystemExit(1)
