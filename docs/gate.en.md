# Lab 44 · Will a one-clock turn-off margin block the pulse?

[Open the lab](index.html?lang=en#gateLab) · [中文](gate.md) · [Packed ROM](packed.en.md) · [Switched beam](port.en.md) · [Pulse bound](pulse.en.md)

![Comparison of upward rounding, downward rounding, omitted tail and direct evaluation](gate.png)

## Clocks and ticks

A clock is one digital period. A width tick is R Cg₀ / 1024 as in lab 41. R is the series charging resistance and Cg₀ is the flat beam capacitance. Request N high clocks and allow B additional clocks for the worst turn-off tail. Supply a positive integer r such that R Cg₀ spans at least r maximum clock periods. The normalized duration is bounded by (N+B)/r. The controller requests ⌈1024(N+B)/r⌉ ticks. It rejects zero duration, zero voltage, zero divisor, widths over 8192 and voltages over 24000 mV.

Compare these profile 0 examples.

| Example | N, B, r | Input mV | Reading |
| --- | --- | ---: | --- |
| Remainder 1 | 1024, 0, 1025 | 14762 | Quotient 1023, remainder 1. Ceiling limit 14761, direct limit 14773 |
| Floor exceeds bound | 128, 0, 127 | 14663 | Floor limit 14663, direct limit 14662, ceiling limit 14651 |
| At the limit | 1024, 0, 1024 | 14761 | High at clock 36, finished at 1060 |
| One extra clock | 1024, 1, 1024 | 14761 | Limit falls to 14748 and the output stays low |
| One clock | 1, 0, 1025 | 24000 | Rounding up gives 1 tick. Rounding down gives 0 and the controller rejects zero width |

**Remainder 1** illustrates quantization loss. The direct bound passes. **Floor exceeds bound** shows a floor pass where the direct bound is inconclusive. Neither example predicts a physical stop. A check mark denotes a pass, a cross means the test did not pass, and a dash indicates no valid reading. Only the ceiling row controls the output. The direct row keeps the duration rational and uses the integer mechanical lower bound from lab 41. Bound exp(−x) from below by raising (1−x/2⁶⁴) to power 2⁶⁴. For the upper bound take the reciprocal of a positive exponential lower bound, rounding outward with 144 binary fractional bits. Display a limit only when both strict integer limits agree. The direct row has no 24000 mV table cap.

## Follow the controller

Select the plot or drag the cursor. Long traces compress time after clock 52. Values refer to the state immediately after an edge. Clock 0 accepts the command. Clocks 1–24 perform restoring division. Each step shifts a new bit into the remainder and compares with r. If large enough, subtract r and append a 1 to the quotient. Clock 25 checks the inputs and issues a lookup. The decision edge is 26 plus lookup latency. Invalid requests finish on clock 25. Zero divisors have no division trace in the UI.

**Cancel high** cancels on edge 55. Clocks 36–54 give 19 high periods. Cancellation can shorten a pulse. The full budget is still checked. **Cancel early** leaves the output low. A zero cancellation edge disables cancellation. A cancellation on the natural falling edge reports completion because all requested clocks were delivered. Reset takes priority and clears the reply. Rest must go low and then high after lockout. Busy inputs are ignored. The timeline begins with an accepted request.

The model allows one charging pulse and passive discharge. Before rearming, an external mechanism must ensure a flat, stationary and uncharged beam. The caller must establish clock bounds, the RC floor, the turn-off allowance and the assumed circuit behavior. The rest signal does not measure these conditions. Jumping to lab 42 transfers model, length, shunt ratio, travel threshold, voltage and budget width. That lab retains its fit, source and drain divisors, mode count and damping. A blocked command can still be explored as a hypothetical pulse.

## Differences across the input grid

Scan N=1…8191, B=0…63 and r=1…16383. There are 8,588,361,792 timing triples. Compare 8 profiles and 1…24000 mV, counting each tuple once for an accepted command without cancellation. The grid has no probability weights. The reference ceiling policy allows 1,346,860,398,713,252 tuples.

| Method | Additional passes | Additional rejects | Net increase |
| --- | ---: | ---: | ---: |
| Round down, reject zero width | 330,091,105,232 | 133,670,400,000 | 196,420,705,232 |
| Ignore B but still round up | 2,302,845,932,892 | 0 | 2,302,845,932,892 |

[Python](../gate/rounding.py) groups by total clocks n=N+B and r, weighting by the number of input pairs for n. [JavaScript](../gate/rounding.mjs) computes cumulative counts by target tick and r. Define H(x)=x(x+1)/2 for nonnegative x and zero for negative x. For 0≤x≤8254 the number of pairs with N+B≤x is H(x)−H(x−64)−H(x−8191). Use ⌊wr/1024⌋ and ⌊((w+1)r−1)/1024⌋ for the two cumulative counts through tick w. Compare histograms bin by bin, then weight by permitted millivolts.

Rounding down yields zero for 696,200 triples. Upward rounding yields one tick. Both table entries cap at 24000 mV across all profiles. Retaining the zero entry in the table gives the count of additional passes. Separately subtract 696200×8×24000 requests rejected by the zero-width rule. These differences measure classification changes. They cannot be read as device failure rates or as counts of violations of the continuous-duration bound.

## Verification and replay

The [hardware](../gate/gate.sv) has 13 formal checks for one divider digit, remainder, range and individual control transitions. The [full replay](../gate/hardware.json) checks 1,924,204 clocks each in RTL and generic netlist. Of 33,248 requests, 56 were interrupted by reset and 33,192 produced replies. Both implementations delivered 749,109 high clocks. An independent counter samples the actual gate in a separate 256-frame UART simulation. Only TX is exposed on the board design. Simulation verifies 4112 bytes and 16,234 transitions. The minimum frequency reported by three iCE40 routes was 19.43 MHz with 1093 logic cells and 29 RAM blocks. No physical board or actuator was connected.

Status codes are 1 complete, 2 inconclusive, 3 invalid, 4 cancelled and 5 unavailable or timed out. A working ROM does not time out in the replay. The PL20T001 header is followed by four big-endian 16-bit integers 256, 24, 8192 and 63. Each 16-byte record contains eight big-endian words. The first combines frame number shifted by 8 bits, status shifted by 4 and profile ID. The remaining words are N, voltage, r, width word, returned limit, observed high clocks and final edge. Read B and cancellation from the corresponding stimulus.

~~~text
node tools/gate.mjs --case round
node tools/gate.mjs --case unproved
node tools/gate.mjs --case edge --csv --sweep
node tools/gate.mjs --case abort --csv
node tools/gate.mjs --frame 0
node --test tests/gate.test.mjs
node gate/audit.mjs
python -B gate/rounding.py
python -B gate/check.py --iv-root IV_ROOT --yosys YOSYS --pnr-root PNR_ROOT --nextpnr NEXTPNR --icepack ICEPACK
~~~

Use the same local tool paths as in [lab 43](packed.en.md) for the last command.
