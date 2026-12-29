# Section 14 · Two ways to lose synchronization

[中文](uart.md) · [Serial replay](index.html?lang=en#uart) · [FPGA fields](fpga.en.md)

Choose **Slow bound**. Byte 129 is hexadecimal 60, decimal 96. This is the low byte of the trip tick in frame 7. The high byte is 01, giving tick 352. All 81,928 bytes decode correctly.

![Byte 129 retains its data but the stop sample lands in the next start bit.](uart.png)

## Moving one ppm beyond each boundary

1. Select **1 ppm slower**. The receiver drops from 956,250 to 956,249 baud. All eight data bits of byte 129 are correct. The stop sample falls at TX tick 120.0001056. The intended window begins at 108 and excludes 120. The receiver sees the next low start bit.
2. Choose **Next byte**. The falling edge for byte 130 arrived while the receiver was still waiting for the previous stop sample. No sampling dots belong to this byte. The trace has nine bad stops and 17 missed starts. The receiver also mistakes ten internal falling edges for starts.
3. Choose **Past fast bound**. At 1,055,556 baud the stop sample for byte 2,939 lands at tick 107.9999886, still in D7. Three bytes have bad stops and none are missed. Decreasing the rate to 1,055,555 restores the whole trace.
4. Select **Data error**. Byte 83 has a high stop bit but corrupt payload. Each source byte is counted once, in priority order as missed, bad stop, data error or correct. Extra starts are counted separately.

Each division is 1 µs at a 12 MHz TX clock. S, D0 through D7 and P mark the start, eight data bits sent low bit first, and stop. After detecting a falling edge the receiver checks the start after eight local ticks and samples each following bit 16 ticks apart. Phase p offsets the first receiver sample from the time origin by p sixteenths of one local sampling period. Changing phase can move the first error. Select **Inspect** after editing the inputs.

## Deriving the bounds

Let r be the receiver baud rate divided by 1 Mbaud. The time between a falling edge and its detection lies in [0, 1/16) receiver bit periods. The stop sample therefore occurs in [9.5/r, 9.5625/r) transmitter bit periods after the true start. To keep this whole interval inside [9, 10), require

```text
9.5625 / 10 ≤ r ≤ 9.5 / 9
```

Earlier bits accumulate less drift. The integer ppm bounds are −43,750 and +55,555. Outside these bounds, actual errors depend on phase, adjacent levels and idle gaps. The model assumes ideal edges, no jitter, no metastability and the new level at an exact coincidence. The decimals come from clock ratios. They do not establish physical UART tolerances.

## Replay the controller

Open the frame selector. Choose ID 23248, phase 14, rule 1696 / N 1 and a delay of 0.625 µs. Choose **Locate trip field** and use the arrow keys to inspect the 16 bytes. **Replay original command** takes the transmitter settings to section 09 to inspect the trip and ideal switch. Serial output follows control. A decoding error cannot rewrite the recorded controller state.

## Reproduction

The [testbench](../validation/uart_trace_tb.sv) observes only TX and samples each falling clock edge after the active edge. RTL and generic netlist simulations each ran for 15,000,000 digital clocks. All 315,088 transitions occurred on identical ticks. The [archive](../validation/uart-edges.gz) stores consecutive transition intervals as little-endian unsigned 16-bit clock counts. TX starts high and first changes at tick 9.

JavaScript locates samples from transitions. The [independent C++ receiver](../validation/uart.cpp) advances every local sample clock. The [report](../validation/uart-reference.json) covers 16 errors in baud rate and four phases. Each digest covers the decoded values, stop bits and missed flags for all 81,928 source bytes. Extra starts are checked separately.

```sh
node tools/uart.mjs --errorPpm=-43751 --first
node tools/uart.mjs --errorPpm=-43751 --phase 7 --byte 442
node tools/uart.mjs --errorPpm 75000 --csv
node --test tests/uart.test.mjs
python -B validation/uart.py
```

The last command requires g++. To regenerate the transitions, first run the [FPGA flow](fpga.en.md) to recover the generic netlist matching the implementation report. Then run `python -B validation/uart_capture.py --iv-root <Icarus-root>`. Omit the option when iverilog and vvp are on PATH. All tests use offline simulation.

