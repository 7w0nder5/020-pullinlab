# Offline FPGA replay

[中文](../fpga/README.md) · [Implementation report](../fpga/implementation.json) · [Frame definition](../fpga/generation.json)

The reference target is iCEBreaker v1.0e with an iCE40UP5K-SG48. The [constraints](../fpga/icebreaker.pcf) use pin 35 for CLK and pin 9 for TX. Only these two pins are present. The controller output does not drive an external switch.

## From the solver to a UART stream

Four paths in order 9, 171, 173 and 23248 contribute 458, 408, 372 and 780 observed ticks. Each has a 1024-word ROM. Bit 15 marks the observation window, bits 14 and 13 are zero and the low 13 bits store the ADC code. Tick 32k+p gives sample k at phase p. The replay iterates over path, phase, policy and delay in that order. The policy indices follow [section 11](comparison.en.md). Delays are 0, 8, 16, 24, 32, 48, 64, 96, 128 and 256 ticks.

The 1,000,000 baud 8N1 stream starts with ASCII `PL20v001`. Exactly 5,120 records follow. Each byte is sent low bit first. Fields spanning several bytes use big-endian order.

|Byte offsets|Contents|
|---|---|
|0–3|Path ID|
|4, 5|Phase, then policy index|
|6–7|Delay in ticks|
|8–9, 10–11|First trip tick and switch tick. Each uses 65535 for absence|
|12|Final consecutive count|
|13|Low four bits give alarm, overflow, first trip seen and switch active, in order|
|14, 15|First sample index, then valid sample count|

The experiment clock pauses during record output. Re-arming starts a fresh trial. There were 3,800 alarms and 2,252 effective switches. RTL and a generic synthesized netlist both reproduced all 81,928 bytes without a mismatch.

## Reproduce and interpret

Run `node fpga/generate.mjs --check fpga` from the project root to rebuild and compare all expected records in memory. Run `node validation/audit.mjs` to check source hashes and recorded results. The [full tool commands](../fpga/README.md) use Icarus Verilog, Yosys, nextpnr-ice40 and IcePack. The separate Python hardware audit expects local build artifacts. Regenerate them with the combined `all` command before running that audit in an extracted package.

Three place-and-route seeds met the 12 MHz replay constraint, with estimated limits of 45.792, 45.600 and 44.312 MHz. The design used 562 of 5,280 logic cells and 12 of 30 RAM blocks. None of those results meets the 51.2 MHz rate corresponding to the model's 512 ticks per period at 100 kHz. The flow used no physical board, serial port or USB device. It cannot establish analog performance, power or signal integrity.

