# From a receiver pin to a record

[Section 23](index.html?lang=en#linkLab) · [中文](link.md) · [Clock drift in section 14](uart.en.md) · [Receiver sources](../link/README.md)

## When does the parser notice a dropped byte?

Choose **Dropped byte**. The stream starts with the eight-byte header `PL20v001`. Each record uses 16 bytes. This case omits the first byte of record zero and brings in the first byte of the next record. Each UART word has a proper start and stop. Only after byte 16 of the shifted record does the parser find the invalid case ID 2304 and raise E4. The accepted count has reached 24. The error position is the count before processing this byte, 23.

Choose **Bad stop**. A low stop bit invalidates the first byte after the header. The receiver reports an error at tick 1101 and the parser drops sync at tick 1102. The count remains 8. Choose **Next event** twice to inspect the next sync and the recovered record zero.

| Input | Code | Before → after | Parser error tick | Accepted at next sync | Recovered record tick |
| --- | --- | --- | ---: | ---: | ---: |
| Three low clocks | E1 | 0 → 0 | 34 | 8 | 2917 |
| Low stop | E2 | 8 → 8 | 1102 | 31 | 5806 |
| Header byte four changed to X | E3 | 3 → 4 | 502 | 16 | 3862 |
| First record shifted | E4 | 23 → 24 | 2902 | 32 | 5806 |

Each fault sequence appends a fresh header and one clean record. The original stream contains just one header. Recovery within that stream is not guaranteed. A valid record out of order raises E5. The final record pulses valid and complete together and ends synchronization.

## Reading the traces

Tick zero is the first rising edge outside reset. Each tick is 1/12 µs. Idle is high. The low start, eight data bits in least-significant-first order and high stop each last 12 ticks. White dots show pin samples. Orange dots show when the logic uses those samples after two synchronizer clocks. For a start at t, the receiver confirms the start at t + 8, reads data at t + 20 through t + 104 in steps of 12, and checks the stop at t + 116. The parser takes the result at t + 117. A short start fails at the confirmation step.

- **Original timing** replays 315,088 simulated transmitter transitions over 15,000,000 clocks. The first byte starts at tick 9. Pulse 7 gives the last header byte at 965. Sync follows at 966. Record zero is valid at 2887 and the final record completes at 12,439,544.
- **Back to back** starts at tick 25 and inserts no additional idle clocks between bytes. The first record is valid at 2902. Both full streams deliver 81,928 bytes and 5,120 records. The original timing has 2,608,178 additional idle clocks between bytes, excluding initial and trailing idle time.
- **Pulse index** starts at zero and counts start and stop errors. Only in the two complete cases do all pulse indices correspond to source byte positions. Open section 14 at the same byte for its independent 16× sampling model. Rate error there leaves this 12× receiver unchanged.

## Verification

~~~sh
node tools/link.mjs --scenario captured --pulse 7
node tools/link.mjs --scenario dropped_byte --csv
node --test tests/link.test.mjs
node validation/link.mjs
python -B link/run.py --self-test
~~~

Projects in `PullInLab/18` store scenario and pulse index in `link`. The CLI option `--pulse` returns pin levels, samples and parser state. In `--csv`, each receiver result occupies a row. Invalid bytes have an empty byte column. The record index and ten fields appear only for a valid record. Missing trip and cut ticks retain the protocol value 65535.

The [offline audit](../validation/link.mjs) checks sources and stimuli against the [report](../validation/link.json), unpacks the [netlist and logs](../validation/link-artifacts.gz), and compares ordered RTL and generic netlist events in all six scenarios. Receiver input transition digests at both levels match the original timing. Temporary pin traces were removed after comparison. A [separate monitor](../validation/link_pulses.sv) records receive and parser outputs. The browser model agrees with all 174,265 [timing rows](../validation/link-pulses.gz), counting the simultaneous final outputs as one row.

For a full run, use the [local tool options](../link/README.md) and Windows Icarus. Reproduce the timing comparison with `python -B validation/link_pulses.py --iv-root <Icarus-root>`. The four formal checks cover local bounds and mutual exclusion under synchronous two-state semantics. The synthesis result has 358 generic cells. Receiver placement, routing, and board tests remain outside this study. Field and order checks alone cannot establish exact content. For example, changing the first sample count from 15 to 14 still passes both checks.
