# PullInLab controller software differential endurance engine

This directory contains a C++17 differential engine for the visible controller
contract. Both paths are software models. `RegisterModel` updates explicit state
in register order. `EventDeadlineReference` independently records accepted
sample events and an absolute physical-tick cut deadline.

Each block has exactly 2,048 physical ticks. Its input is a pure function of
profile, block number, tick number, and a fixed profile seed. The first 16 block
classes provide directed reset/arm/valid priority, pauses, threshold equality,
delays 0/1/511, accepted samples 256/257, saturated first index, pending-state
clear, re-arm, and hold length 16. Remaining fields use SplitMix64 pressure.
Related ticks are intentionally not treated as statistically independent.

Number spaces are disjoint:

- `main`: blocks `[0, 140737488355328)`, counters from `0`.
- `control`: blocks `[281474976710656, 422212465065984)`, counters from
  `9223372036854775808`.
- `selftest`: a separate high block and counter range.

Build with `powershell -ExecutionPolicy Bypass -File endurance/build.ps1`.
The build record in `out/endurance/build.json` supplies the exact source SHA and
compiler version used by run and replay commands.

`selftest` compares single-thread and four-thread summaries, requires every
directed coverage field, and deliberately mutates threshold equality. The
mutation must produce `mutation/failure.json`. `replay` executes one complete
block. `run` writes an atomic `checkpoint.txt` and `minutes.jsonl`; `--resume`
requires the same profile, thread count, source hash, per-thread arithmetic block
sequence, and existing checkpoint. Active time begins only after successful
resume validation, so stopped time is excluded. A lock file prevents a second
fresh process from using the same output directory.

On the first mismatch the process saves the exact input, both outputs, block,
global counter, tick, source/tool summary, and replay command, then exits nonzero.
The output digest and exit status depend on every per-tick six-output comparison;
the mutation selftest is the executable proof that the comparison path remains
active under `-O3`.
