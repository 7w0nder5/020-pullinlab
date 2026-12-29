# PL20v001 offline receiver

This directory adds a synthesizable receive-only counterpart to the existing
`fpga/expected.bin` transmit stream. It does not modify the sender, expose a
board pin, or access a serial device.

The protocol follows `fpga/generation.json`, `fpga/README.md`, `fpga/board.sv`,
`src/uart.mjs`, and `validation/uart*`.

- 12 MHz clock, 1,000,000 baud, twelve clocks per bit
- idle high, one low start bit, eight data bits least-significant bit first,
  no parity, and one high stop bit
- one eight-byte ASCII header `PL20v001`
- 5,120 records of 16 bytes, with multi-byte fields in big-endian order

`uart_rx_12x.sv` confirms the start level near the center of the start bit,
samples each data bit once per twelve clocks, checks the stop bit, and waits for
an observed high level after a stop error. `pl20_parser.sv` validates the exact
field and ordering constraints used by `src/uart.mjs`. A framing, field, or
ordering error drops synchronization. The parser then searches for a new full
`PL20v001` header.

## Two complete replays

`clean` sends all 81,928 bytes with no idle gap beyond the stop bit.
`captured` drives the simulated transmitter edges from `validation/uart-edges.gz`
for all 15,000,000 board clocks. The first edge occurs at tick 9. The capture
retains 2,608,178 extra idle clocks between bytes and 2,560,453 after the last
stop bit. Both tests use reset before the stimulus and allow 200 idle clocks
after it for receiver output.

The independent decoder reconstructs 8N1 words from little-endian 16-bit
transition deltas, rejects off-grid edges or invalid stop bits, then compares
the entire decoded buffer with `fpga/expected.bin`. The bench reads **absolute
transition ticks** for the captured replay. A separate monitor samples the
receiver input at every positive clock edge and exports every transition.
For RTL and generic netlist separately, the runner compares the tick list
exactly and hashes its original delta encoding before removing the temporary
trace. The report records both hashes under `results[].capture`.

Each full replay must produce a single synchronization at byte count 8, all
5,120 frame indices and ten fields per frame in order, and one completion at
frame 5,119 and byte count 81,928. Each stage is compared to the binary
reference, then both logs are compared byte for byte.

## Recovery checks

An error position counts accepted UART bytes **before** the error. A sync
position counts accepted bytes **through** the end of the header. A bad stop
rejects its byte. A disturbed header and an invalid record still consume their
bytes. The short low pulse creates no accepted byte.

| Input | Ordered events before recovered frame 0 | Accepted bytes |
|---|---|---:|
| Bad stop on the first payload byte | SYNC 8 → ERROR 2 8 → SYNC 31 | 47 |
| Drop the first payload byte and append the next record's first byte | SYNC 8 → ERROR 4 23 → SYNC 32 | 48 |
| Disturb header byte 3 | ERROR 3 3 → SYNC 16 | 32 |
| Three-clock low before the header | ERROR 1 0 → SYNC 8 | 24 |

Each test ends with one complete header and the first valid record. Only
frame 0 may be emitted. No completion may occur. The original stream carries
just one header, so recovery after a dropped byte requires a fresh header.
The report retains every ordered event, including the recovery fields and
summary, in `results[].orderedEvents` for each negative test.

## Reproduction

Run the decoder and mutation checks without writing files or using HDL tools.
The checks corrupt locations, order, counts, field values and edge ticks.
Dropped and duplicate events are tested with recomputed summary counts.

```text
python -B link/run.py --self-test
```

Run all checks from the repository root using a local Windows Icarus
installation and Yosys. The Icarus root contains `bin/iverilog.exe`,
`bin/vvp.exe` and `lib/ivl`. Omit both options when the tools are on `PATH`.

```text
python -B link/run.py --yosys <yosys-executable> --iv-root <Icarus-root>
```

The full run writes project artifacts under `out/link/`. It repeats the
mutation checks, proves local state invariants, synthesizes a generic netlist,
runs six scenarios at both levels, and records source and log hashes in
`out/link/result.json`. The final scan checks for local project and home paths.

中文复核说明：`clean` 连发字节，`captured` 按发送端仿真原始边沿回放。
两种输入都要在 RTL 与通用网表上逐帧、逐字段核对。错误位置以错误前已接收的
字节数计，同步位置包含报头末字节。四组负例都需在完整报头后恢复出第 0 帧。
原始流只有一个报头，丢字节后须等新报头才能重新同步。

This is synchronous two-state digital verification. It does not validate input
metastability, clock drift, analog signal integrity, a board, a serial port,
USB, placement, routing, timing closure, or power.
