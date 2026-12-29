"""Recompute the offline PL20v001 receive, recovery, synthesis, and formal evidence."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
from datetime import datetime, timezone
import gzip
from hashlib import sha256
from itertools import accumulate
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
from time import perf_counter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "out" / "link"
EXPECTED = ROOT / "fpga" / "expected.bin"
HEADER = b"PL20v001"
FRAME_BYTES = 16
FRAME_COUNT = 5120
TOTAL_BYTES = 8 + FRAME_BYTES * FRAME_COUNT
CAPTURE_TICKS = 15_000_000
EDGE_FILE = "validation/uart-edges.gz"

RTL_SOURCES = (
    "link/uart_rx_12x.sv",
    "link/pl20_parser.sv",
    "link/link_top.sv",
    "link/link_tb.sv",
)
LINK_SOURCES = RTL_SOURCES + (
    "link/formal.ys",
    "link/synth.ys",
    "link/README.md",
    "link/run.py",
)
PROTOCOL_SOURCES = (
    "fpga/expected.bin",
    "fpga/generation.json",
    "fpga/implementation.json",
    "fpga/README.md",
    "fpga/board.sv",
    "src/uart.mjs",
    "validation/uart.cpp",
    "validation/uart.py",
    "validation/uart.json",
    EDGE_FILE,
    "validation/uart-reference.json",
    "validation/uart_trace_tb.sv",
    "validation/uart_capture.py",
)


def digest(data: bytes) -> str:
    return sha256(data).hexdigest()


def file_hash(relative: str) -> str:
    return digest((ROOT / relative).read_bytes())


def run(command: list[str], *, env: dict[str, str] | None = None) -> tuple[str, float]:
    start = perf_counter()
    process = subprocess.run(command, cwd=ROOT, env=env, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, check=False)
    seconds = perf_counter() - start
    text = process.stdout.decode("utf-8", errors="replace")
    if process.returncode:
        raise RuntimeError(f"command failed ({process.returncode}): {command[0]}\n{text}")
    return text, seconds


def find_tool(explicit: str | None, default: str, description: str) -> str:
    path = explicit or shutil.which(default)
    if not path:
        raise ValueError(f"{description} required; use the explicit command option")
    return str(Path(path).resolve())


def prepare_icarus(root: Path, temporary: Path) -> tuple[str, str, dict[str, str]]:
    source_bin = root / "bin"
    source_ivl = root / "lib" / "ivl"
    if not (source_bin / "iverilog.exe").is_file() or not (source_bin / "vvp.exe").is_file():
        raise ValueError("Icarus root must contain bin/iverilog.exe and bin/vvp.exe")
    if not source_ivl.is_dir():
        raise ValueError("Icarus root must contain lib/ivl")
    target = temporary / "ucrt64"
    shutil.copytree(source_bin, target / "bin")
    shutil.copytree(source_ivl, target / "lib" / "ivl")
    env = os.environ.copy()
    env["PATH"] = str(target / "bin") + os.pathsep + env.get("PATH", "")
    return str(target / "bin" / "iverilog.exe"), str(target / "bin" / "vvp.exe"), env


def record_tuple(data: bytes, frame: int) -> tuple[int, ...]:
    offset = 8 + frame * FRAME_BYTES
    part = data[offset:offset + FRAME_BYTES]
    if len(part) != FRAME_BYTES:
        raise ValueError("truncated expected record")
    return (
        frame,
        int.from_bytes(part[0:4], "big"),
        part[4],
        part[5],
        int.from_bytes(part[6:8], "big"),
        int.from_bytes(part[8:10], "big"),
        int.from_bytes(part[10:12], "big"),
        part[12],
        part[13],
        part[14],
        part[15],
    )


def validate_protocol(data: bytes) -> list[tuple[int, ...]]:
    if len(data) != TOTAL_BYTES or data[:8] != HEADER:
        raise ValueError("fpga/expected.bin shape or header differs")
    generation = json.loads((ROOT / "fpga" / "generation.json").read_bytes())
    if generation["header"] != "PL20v001" or generation["recordBytes"] != FRAME_BYTES:
        raise ValueError("generation protocol differs")
    if generation["frameCount"] != FRAME_COUNT or generation["expectedBytes"] != TOTAL_BYTES:
        raise ValueError("generation stream size differs")
    if generation["expectedSha256"] != digest(data):
        raise ValueError("generation expected hash differs")
    cases = generation["caseIds"]
    delays = generation["delays"]
    rules = generation["rules"]
    if cases != [9, 171, 173, 23248] or delays != [0,8,16,24,32,48,64,96,128,256]:
        raise ValueError("generation order differs")
    if rules != [{"threshold":1504,"n":1},{"threshold":1504,"n":4},
                  {"threshold":1536,"n":4},{"threshold":1696,"n":1}]:
        raise ValueError("generation rule table differs")
    rows: list[tuple[int, ...]] = []
    for frame in range(FRAME_COUNT):
        row = record_tuple(data, frame)
        _, case_id, phase, rule, delay, alarm, cut, run_length, flags, index, samples = row
        expected_case = cases[frame // 1280]
        expected_phase = (frame // 40) % 32
        expected_rule = (frame // 10) % 4
        expected_delay = delays[frame % 10]
        if (case_id, phase, rule, delay) != (expected_case, expected_phase,
                                             expected_rule, expected_delay):
            raise ValueError(f"frame order differs at {frame}")
        alarm_present = alarm != 0xFFFF
        cut_present = cut != 0xFFFF
        n = rules[rule]["n"]
        if flags != (5 * int(alarm_present) + 8 * int(cut_present)):
            raise ValueError(f"flags differ at {frame}")
        if run_length > n or not (1 <= samples <= 32) or index >= samples:
            raise ValueError(f"field range differs at {frame}")
        if alarm_present:
            if alarm != index * 32 + phase or index + 1 < n:
                raise ValueError(f"alarm fields differ at {frame}")
        elif index != 0 or run_length >= n:
            raise ValueError(f"absent alarm fields differ at {frame}")
        if cut_present and (not alarm_present or cut != alarm + delay):
            raise ValueError(f"cut fields differ at {frame}")
        rows.append(row)
    return rows


def decode_edges(edges: list[int]) -> tuple[bytes, list[int]]:
    """Recover bytes from 12-clock symbols without consulting any expected data."""
    if not edges or len(edges) % 2 or edges[0] <= 0 or edges[-1] >= CAPTURE_TICKS:
        raise ValueError("invalid capture endpoints")
    if any(a >= b for a, b in zip(edges, edges[1:])):
        raise ValueError("non-increasing transition ticks")
    starts, data = [], bytearray()
    index = 0
    while index < len(edges):
        start = edges[index]
        if start + 120 > CAPTURE_TICKS or index % 2:
            raise ValueError(f"invalid start at tick {start}")
        starts.append(start)
        word = 0
        # Begin low. Each rising or falling edge sets a new level for
        # the remaining symbols. Reject edges between symbol boundaries.
        while index < len(edges) and edges[index] < start + 120:
            symbol, skew = divmod(edges[index] - start, 12)
            if skew:
                raise ValueError(f"off-grid edge at tick {edges[index]}")
            if symbol:
                word ^= (1024 - (1 << symbol))
            index += 1
        if not word & 512:
            raise ValueError(f"low stop bit at byte {len(data)}")
        data.append((word >> 1) & 255)
    return bytes(data), starts


def read_capture(expected: bytes) -> tuple[list[int], dict[str, object]]:
    meta = json.loads((ROOT / "validation/uart.json").read_bytes())
    upstream = ("validation/uart_trace_tb.sv", "validation/uart_capture.py",
                "fpga/expected.bin", "fpga/implementation.json")
    if meta["sourceSha256"] != {path: file_hash(path) for path in upstream}:
        raise ValueError("capture source differs")
    implementation = json.loads((ROOT / "fpga/implementation.json").read_bytes())
    if meta["netlistSha256"] != implementation["results"]["synthesis"]["netlistSha256"]:
        raise ValueError("capture transmitter netlist differs")
    raw = gzip.decompress((ROOT / EDGE_FILE).read_bytes())
    if len(raw) != 2 * meta["transitions"] or digest(raw) != meta["edgeSha256"]:
        raise ValueError("transition count or digest differs")
    deltas = [value for value, in struct.iter_unpack("<H", raw)]
    edges = list(accumulate(deltas))
    decoded, starts = decode_edges(edges)
    if decoded != expected:
        raise ValueError("independent UART decode differs from fpga/expected.bin")
    checks = dict(format="PullInLab/TX/1", ticks=CAPTURE_TICKS, transitions=len(edges),
                  bytes=len(decoded), firstStart=starts[0], lastStart=starts[-1],
                  lastEdge=edges[-1], maxGap=max(deltas), tickDifferences=0)
    if any(meta[key] != value for key, value in checks.items()):
        raise ValueError("capture metadata differs")
    gaps = [b-a-120 for a, b in zip(starts, starts[1:])]
    return edges, dict(**checks, source=EDGE_FILE, compressedSha256=file_hash(EDGE_FILE),
                       edgeSha256=digest(raw), decodedSha256=digest(decoded),
                       decodedByteMismatches=0, interByteIdleTicks=sum(gaps),
                       maxInterByteIdleTicks=max(gaps), tailIdleTicks=CAPTURE_TICKS-starts[-1]-120)


def verify_observed(edges: list[int], observed: list[int]) -> str:
    if edges != observed:
        raise ValueError("receiver input transitions differ from transmitter capture")
    deltas = [observed[0]] + [b-a for a, b in zip(observed, observed[1:])]
    return digest(struct.pack(f"<{len(deltas)}H", *deltas))


def write_hex(path: Path, data: bytes) -> None:
    path.write_text("".join(f"{value:02x}\n" for value in data), encoding="ascii", newline="\n")


def make_scenarios(expected: bytes) -> dict[str, dict[str, object]]:
    size = len(HEADER)
    first = expected[size:size + FRAME_BYTES]
    restart = HEADER + first
    shifted = first[1:] + expected[size + FRAME_BYTES:size + FRAME_BYTES + 1]
    if int.from_bytes(shifted[:4], "big") in (9, 171, 173, 23248):
        raise ValueError("dropped byte must create an invalid case ID")
    disturbed = b"PL2Xv001"
    mismatch = next(i for i, (a, b) in enumerate(zip(disturbed, HEADER)) if a != b)

    def stream(data, *, stop=-1, gap=-1, glitch=-1, before=()):
        return dict(data=data, stopFault=stop, gapAfter=gap, startGlitchBefore=glitch,
                    beforeRecovery=before, sha256=digest(data))

    return {
        "clean": stream(expected),
        "captured": stream(expected),
        "bad_stop": stream(HEADER + first + restart, stop=size, gap=size,
                           before=(("SYNC", size), ("ERROR", 2, size))),
        "dropped_byte": stream(HEADER + shifted + restart, gap=size + len(shifted) - 1,
                               before=(("SYNC", size), ("ERROR", 4, size + len(shifted) - 1))),
        "header_interference": stream(disturbed + restart, before=(("ERROR", 3, mismatch),)),
        "false_start": stream(restart, glitch=0, before=(("ERROR", 1, 0),)),
    }


def write_stimuli(scenarios, edges):
    for name, item in scenarios.items():
        path = OUT / f"scenario_{name}.hex"
        if name == "captured":
            path.write_text("".join(f"{tick:08x}\n" for tick in edges), encoding="ascii", newline="\n")
            item["edges"] = edges
        else:
            write_hex(path, item["data"])
        item["path"] = path.relative_to(ROOT).as_posix()
        item["stimulusSha256"] = digest(path.read_bytes())


def expected_events(item, clean_rows):
    # A malformed stop drops one byte. Header and field mismatches consume
    # their offending bytes. A short start consumes none.
    accepted = len(item["data"]) - int(item["stopFault"] >= 0)
    prefix = item["beforeRecovery"]
    if prefix:
        # A fresh header and exactly one record terminate each negative input.
        return [*prefix, ("SYNC", accepted - FRAME_BYTES), ("FRAME", *clean_rows[0]),
                ("SUMMARY", 1, 1, 1 + int(prefix[0][0] == "SYNC"), 0, accepted)]
    return [("SYNC", len(HEADER)), *(("FRAME", *row) for row in clean_rows),
            ("COMPLETE", FRAME_COUNT-1, TOTAL_BYTES), ("SUMMARY", FRAME_COUNT, 0, 1, 1, TOTAL_BYTES)]


def describe(events):
    return dict(events=events,
                frames=[e[1:] for e in events if e[0] == "FRAME"],
                errors=[e[1:] for e in events if e[0] == "ERROR"],
                syncs=[e[1] for e in events if e[0] == "SYNC"],
                completes=[e[1:] for e in events if e[0] == "COMPLETE"],
                receivedBytes=events[-1][-1])


def parse_log(text: str) -> dict[str, object]:
    arity = {"FRAME": 11, "ERROR": 2, "SYNC": 1, "COMPLETE": 2, "SUMMARY": 5}
    events = []
    lines = text.splitlines()
    if lines and re.fullmatch(r"link/link_tb\.sv:\d+: \$finish called at \d+ \(1ps\)", lines[-1]):
        lines.pop()
    for line in lines:
        words = line.split()
        if (not words or len(words)-1 != arity.get(words[0])
                or any(not word.isascii() or not word.isdecimal() for word in words[1:])):
            raise ValueError(f"invalid simulator event: {line}")
        if events and events[-1][0] == "SUMMARY":
            raise ValueError("event follows SUMMARY")
        events.append((words[0], *map(int, words[1:])))
    if not events or events[-1][0] != "SUMMARY":
        raise ValueError("missing SUMMARY")
    parsed = describe(events)
    counts = tuple(len(parsed[key]) for key in ("frames", "errors", "syncs", "completes"))
    if events[-1][1:5] != counts:
        raise ValueError("summary counters differ")
    return parsed


def verify_scenario(name: str, item: dict[str, object], parsed: dict[str, object],
                    clean_rows: list[tuple[int, ...]]) -> None:
    reference = expected_events(item, clean_rows)
    if parsed != describe(reference):
        for i, (got, want) in enumerate(zip(parsed["events"], reference)):
            if got != want:
                raise ValueError(f"{name} event {i}: got {got}, expected {want}")
        raise ValueError(f"{name} event count or grouped results differ")


def simulate(vvp, stage, env, name, item, clean_rows):
    command = [vvp, f"out/link/{stage}.vvp"]
    observed = OUT / f"{stage}_observed.txt"
    if name == "captured":
        command.extend([f"+EDGES={item['path']}", f"+EDGE_COUNT={len(item['edges'])}",
                        f"+TICKS={CAPTURE_TICKS}", f"+OBSERVED={observed.relative_to(ROOT).as_posix()}"])
    else:
        command.extend([f"+STREAM={item['path']}", f"+LENGTH={len(item['data'])}",
                        f"+STOP_FAULT={item['stopFault']}", f"+GAP_AFTER={item['gapAfter']}",
                        f"+START_GLITCH_BEFORE={item['startGlitchBefore']}"])
    text, seconds = run(command, env=env)
    log = OUT / f"{stage}_{name}.log"
    log.write_text(text, encoding="utf-8", newline="\n")
    parsed = parse_log(text)
    verify_scenario(name, item, parsed, clean_rows)
    trace_hash = None
    if name == "captured":
        ticks = list(map(int, observed.read_bytes().splitlines()))
        trace_hash = verify_observed(item["edges"], ticks)
        observed.unlink()
    return dict(parsed=parsed, seconds=seconds, logSha256=digest(log.read_bytes()),
                observedEdgeSha256=trace_hash)



def self_test(scenarios, clean_rows, edges):
    """Corrupt fixtures in memory and require that the real verifier rejects each."""
    rejected = []

    def must_reject(label, action):
        try:
            action()
        except ValueError:
            rejected.append(label)
        else:
            raise ValueError(f"mutation escaped verification: {label}")

    for name, item in scenarios.items():
        events = expected_events(item, clean_rows)

        def verify(changed):
            text = "\n".join(" ".join(map(str, row)) for row in changed)
            verify_scenario(name, item, parse_log(text), clean_rows)

        def mutate(label, body, *, accepted=None):
            # Repair the counters, so cardinality changes must be rejected by
            # the event oracle even with an internally consistent SUMMARY.
            counts = Counter(row[0] for row in body)
            total = events[-1][-1] if accepted is None else accepted
            summary = ("SUMMARY", counts["FRAME"], counts["ERROR"], counts["SYNC"],
                       counts["COMPLETE"], total)
            must_reject(f"{name}.{label}", lambda: verify([*body, summary]))

        verify(events)
        body = events[:-1]
        mutate("receivedBytes", body, accepted=events[-1][-1] + 1)
        if not item["beforeRecovery"]:
            for index in (0, FRAME_COUNT//2, FRAME_COUNT-1):
                bad = body.copy()
                frame = bad[index+1]
                bad[index+1] = (*frame[:-1], frame[-1] ^ 1)
                mutate(f"field{index}", bad)
            mutate("earlyCompletion", [*body[:-2], body[-1], body[-2]])
            mutate("missingCompletion", body[:-1])
            continue
        error = next(i for i, event in enumerate(body) if event[0] == "ERROR")
        _, code, position = body[error]
        for label, replacement in (
            ("wrongErrorCode", [("ERROR", code+1, position)]),
            ("wrongErrorPosition", [("ERROR", code, position+1)]),
            ("missingError", []), ("extraError", [body[error], body[error]]),
        ):
            mutate(label, [*body[:error], *replacement, *body[error+1:]])
        for i, event in enumerate(body):
            if event[0] == "SYNC":
                mutate(f"syncPosition{i}", [*body[:i], ("SYNC", event[1]+1), *body[i+1:]])
        mutate("missingSync", [*body[:-2], body[-1]])
        mutate("extraSync", [*body[:-1], body[-2], body[-1]])
        mutate("eventOrder", [*body[:error], body[error+1], body[error], *body[error+2:]])
        mutate("frameBeforeSync", [*body[:-2], body[-1], body[-2]])
        mutate("recoveredFields", [*body[:-1], ("FRAME", *clean_rows[1])])
        mutate("unexpectedComplete", [*body, ("COMPLETE", 0, events[-1][-1])])
        must_reject(f"{name}.duplicateSummary", lambda: verify([*events, events[-1]]))
        must_reject(f"{name}.unknownEvent", lambda: verify([("OTHER", 0), *events]))
    skewed = [edges[0], edges[1]+1, *edges[2:]]
    must_reject("capture.offGrid", lambda: decode_edges(skewed))
    must_reject("capture.truncated", lambda: decode_edges(edges[:-1]))
    must_reject("capture.pinSkew", lambda: verify_observed(edges, skewed))
    must_reject("capture.omittedEdges", lambda: verify_observed(edges, edges[2:]))
    return dict(rejected=len(rejected), mutations=rejected)


def summarize_pair(name, item, rtl, net, capture):
    if rtl["parsed"] != net["parsed"] or rtl["logSha256"] != net["logSha256"]:
        raise ValueError(f"{name} RTL/netlist event mismatch")
    parsed = rtl["parsed"]
    counts = Counter(code for code, _ in parsed["errors"])
    negative = bool(item["beforeRecovery"])
    summary = dict(
        name=name, streamBytes=len(item["data"]), inputSha256=item["sha256"],
        stimulusSha256=item["stimulusSha256"],
        stopFaultByte=None if item["stopFault"] < 0 else item["stopFault"],
        gapAfterByte=None if item["gapAfter"] < 0 else item["gapAfter"],
        startGlitchBeforeByte=None if item["startGlitchBefore"] < 0 else item["startGlitchBefore"],
        frames=len(parsed["frames"]), errorsByCode={str(k):v for k,v in sorted(counts.items())},
        errorEvents=parsed["errors"], syncEvents=len(parsed["syncs"]),
        syncPositions=parsed["syncs"], completeEvents=len(parsed["completes"]),
        completionPositions=parsed["completes"], fieldMismatches=0,
        firstRecoveredFrame=list(parsed["frames"][-1]) if negative else None,
        receivedBytes=parsed["receivedBytes"], rtlNetlistMismatches=0,
        eventSha256=rtl["logSha256"], rtlLogSha256=rtl["logSha256"],
        netlistLogSha256=net["logSha256"],
        rtlSeconds=rtl["seconds"], netlistSeconds=net["seconds"])
    if negative:
        summary["orderedEvents"] = parsed["events"]
    if name == "captured":
        if not rtl["observedEdgeSha256"] == net["observedEdgeSha256"] == capture["edgeSha256"]:
            raise ValueError("pin transition digest mismatch")
        summary["capture"] = dict(**capture, rtlObservedEdgeSha256=rtl["observedEdgeSha256"],
                                  netlistObservedEdgeSha256=net["observedEdgeSha256"])
    return summary


def scan_local_paths() -> None:
    forms = set()
    for value in (str(ROOT), str(Path.home())):
        forms.add(value.encode("utf-8"))
        forms.add(value.replace("\\", "/").encode("utf-8"))
    for base in (HERE, OUT):
        for path in base.rglob("*"):
            if not path.is_file():
                continue
            data = path.read_bytes()
            for marker in forms:
                if marker and marker in data:
                    raise ValueError(f"local absolute path leaked into {path.relative_to(ROOT)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--yosys")
    parser.add_argument("--iv-root", type=Path)
    parser.add_argument("--self-test", action="store_true",
                        help="check capture and event mutations without simulation or writes")
    args = parser.parse_args()
    start_all = perf_counter()
    expected = EXPECTED.read_bytes()
    clean_rows = validate_protocol(expected)
    edges, capture = read_capture(expected)
    scenarios = make_scenarios(expected)
    mutations = self_test(scenarios, clean_rows, edges)
    if args.self_test:
        print(json.dumps(dict(capture=capture, selfTest=mutations), indent=2))
        return
    sources = {path:file_hash(path) for path in PROTOCOL_SOURCES + LINK_SOURCES}
    OUT.mkdir(parents=True, exist_ok=True)
    write_stimuli(scenarios, edges)
    yosys = find_tool(args.yosys, "yosys", "Yosys")
    if args.iv_root is None:
        iverilog_path = shutil.which("iverilog")
        if not iverilog_path:
            raise ValueError("Icarus root required; use --iv-root")
        iv_root = Path(iverilog_path).resolve().parent.parent
    else:
        iv_root = args.iv_root.resolve()

    yosys_version = run([yosys, "-V"])[0].splitlines()[0]
    with tempfile.TemporaryDirectory(prefix="pullin-link-iv-") as folder:
        iverilog, vvp, iv_env = prepare_icarus(iv_root, Path(folder))
        iv_version = run([iverilog, "-V"], env=iv_env)[0].splitlines()[0]
        rtl_compile, rtl_compile_seconds = run(
            [iverilog, "-g2012", "-s", "link_tb", "-o", "out/link/rtl.vvp", *RTL_SOURCES],
            env=iv_env)
        (OUT / "rtl_compile.log").write_text(rtl_compile, encoding="utf-8", newline="\n")

        formal_log, formal_seconds = run([yosys, "-ql", "out/link/formal.log", "link/formal.ys"])
        if formal_log:
            with (OUT / "formal.log").open("a", encoding="utf-8", newline="\n") as handle:
                handle.write(formal_log)
        proof_successes = (OUT / "formal.log").read_text(encoding="utf-8", errors="replace").count("SUCCESS!")
        if proof_successes != 4:
            raise ValueError(f"expected 4 formal successes, found {proof_successes}")

        synthesis_stdout, synthesis_seconds = run(
            [yosys, "-ql", "out/link/synthesis.log", "link/synth.ys"])
        if synthesis_stdout:
            with (OUT / "synthesis.log").open("a", encoding="utf-8", newline="\n") as handle:
                handle.write(synthesis_stdout)
        net_compile, net_compile_seconds = run(
            [iverilog, "-g2012", "-s", "link_tb", "-o", "out/link/netlist.vvp",
             "out/link/netlist.v", "link/link_tb.sv"], env=iv_env)
        (OUT / "netlist_compile.log").write_text(net_compile, encoding="utf-8", newline="\n")

        results = []
        with ThreadPoolExecutor(max_workers=2) as pool:
            for name, item in scenarios.items():
                jobs = [pool.submit(simulate, vvp, stage, iv_env, name, item, clean_rows)
                        for stage in ("rtl", "netlist")]
                rtl, net = [job.result() for job in jobs]
                results.append(summarize_pair(name, item, rtl, net, capture))
                print(f"verified {name} on RTL and generic netlist", flush=True)


    for generated_program in (OUT / "rtl.vvp", OUT / "netlist.vvp"):
        generated_program.unlink(missing_ok=True)

    if sources != {path:file_hash(path) for path in PROTOCOL_SOURCES + LINK_SOURCES}:
        raise ValueError("sources changed during simulation")
    synthesis_text = (OUT / "synthesis.log").read_text(encoding="utf-8", errors="replace")
    cell_matches = re.findall(r"^\s+(\d+) cells\s*$", synthesis_text, flags=re.MULTILINE)
    report = dict(
        schema="pullinlab-link-receiver-v2",
        generatedAtUtc=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        protocol=dict(clockHz=12000000, baud=1000000, clocksPerBit=12, format="8N1",
                      idleLevel=1, dataBitOrder="least-significant-bit-first",
                      header="PL20v001", headerBytes=8, recordBytes=16,
                      frameCount=FRAME_COUNT, streamBytes=TOTAL_BYTES,
                      multiByteOrder="big-endian",
                      resynchronization="a new complete PL20v001 header is required"),
        sourceSha256=sources,
        tools=dict(yosys=yosys_version, iverilog=iv_version),
        commands=dict(recompute="python -B link/run.py --yosys <yosys-executable> --iv-root <Icarus-root>",
                      selfTest="python -B link/run.py --self-test"),
        selfTest=mutations,
        formal=dict(successes=proof_successes, seconds=formal_seconds,
                    semantics="synchronous two-state reset establishment and one-step state-invariant induction",
                    properties=["receiver state and sample counter bounds",
                                "mutually exclusive receiver result pulses",
                                "parser header, record, ordering, and frame counter bounds"]),
        synthesis=dict(seconds=synthesis_seconds,
                       cells=None if not cell_matches else int(cell_matches[-1]),
                       netlistSha256=digest((OUT / "netlist.v").read_bytes())),
        compilation=dict(rtlSeconds=rtl_compile_seconds, netlistSeconds=net_compile_seconds),
        results=results,
        pathScan=dict(localAbsolutePathMatches=0),
        runtimeSeconds=perf_counter()-start_all,
        limitations=[
            "The existing stream contains one header only; after a dropped byte the receiver cannot recover within that stream without a new PL20v001 header.",
            "Verification is synchronous two-state digital logic and does not model input metastability, clock drift, analog signal integrity, placement, routing, timing closure, power, a board, serial, or USB.",
            "Formal checks prove local state invariants; complete stream and recovery behavior are established by RTL and generic-netlist simulation.",
        ])
    (OUT / "result.json").write_text(json.dumps(report, indent=2)+"\n", encoding="utf-8", newline="\n")
    scan_local_paths()
    print(json.dumps({"schema":report["schema"], "formal":proof_successes,
                      "frames":results[0]["frames"], "scenarios":len(results),
                      "rtlNetlistMismatches":0, "runtimeSeconds":report["runtimeSeconds"]}))


if __name__ == "__main__":
    main()
