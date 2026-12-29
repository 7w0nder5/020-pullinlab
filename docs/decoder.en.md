# 28 · Which readings survive fixed-point decoding?

[Open the experiment](index.html?lang=en#decoderLab) · [中文](decoder.md) · [Joint inversion](dual.en.md) · [Home](../README.en.md)

Enter 711 for the short pulse and 1808 for the long pulse. Each code is individually reachable. The first band runs from boundary 1098 to 1103 and the second from 1090 to 1097. A gap separates them. Round each band outwards first and the two overlap at 48400–48401. That shortcut accepts 14 impossible pairs across the table. The circuit compares boundary indices first and rejects all 14.

![Intersection, handshake timing and serial record](decoder.png)

## Three checks

| Short A | Long B | Lower–upper | What to look for |
| --- | --- | --- | --- |
| 1023 | 1026 | 53–375 | Widest span of 322 units |
| 625 | 1832 | 52417–52429 | Tail branch, first serial record at byte 8 and tick 5015 |
| 970 | 1258 | 19548–19748 | With five stalls, transfer at edge 9 and ready again at 10 |

One unit equals 1/65536 of the initial gap. Clamp the plate at the same position for both pulses. Charge for one tick and 29 ticks, resetting fully after each. Use the zero calibration from section 25 with a four-tick sensing parameter, a hold capacitor of 4 Cₛ₀ and stray capacitance of 0.25 Cₛ₀. Each reading can independently shift by −1, 0 or +1 code. The tables stay fixed when other sections change. A moving plate can occupy different positions during the two measurements.

## Intersect first, then round

1. Merge the half-code crossings of both curves and the travel limits on 0 ≤ u ≤ 0.8. The 1211 ordered boundaries delimit 1210 constant-code regions. Each short or long ROM entry stores two 11-bit boundary indices. The respective depths are 512 and 1024.
2. Only B = 1832 has a second band. The main band runs from 1160 to 1178, the tail from 1206 to 1210. A separate comparator handles the tail, reached only with A from 625 to 630. This calibration has no coincident half-code crossings or point-only intersections. Accept a branch if the greater lower index lies strictly below the smaller upper index. At most one branch survives.
3. A third ROM holds 2048 words of 16 bits for floor(65536 u). Use that value for the lower bound and add one for the upper bound. An independent 55-digit computation found a minimum spacing of 2.2472 × 10⁻⁶ and a minimum distance of 0.001064 to an integer after scaling any positive boundary. Outward rounding thus encloses the original interval and adds less than two units of width. Recheck the branches, endpoints and rounding conditions after any circuit change.

## Timing and records

The diagram samples signals just before each rising edge. At edge 0 both request and ready are high. The following edges intersect the bands, latch the lower bound and latch the upper bound. The response is valid from edge 4 until take completes the transfer. For s stalls the result stays stable, transfers at 4+s and permits another request at 5+s. Synchronous reset cancels an outstanding request. Read the outputs only while response is high.

| status | Meaning |
| --- | --- |
| 0 | Reachable, conservative interval returned |
| 1 | A outside 625–1025, takes priority |
| 2 | A in range, B outside 1023–1835 |
| 3 | Both in range, no common position |

Rejections return two zeros. The single-request waveform permits 0–15 stalls. The full stream uses a separate fixed schedule. It scans 326013 pairs with A in the outer loop and B in the inner loop, reporting only the 3636 reachable pairs on TX. The sender uses a 12 MHz clock, 1 Mbaud and 8N1. The ASCII header `PL20D001` distinguishes this stream from section 14. Each following eight-byte record contains A, B, lower and upper as big-endian unsigned 16-bit words.

With zero-based slot j = (A − 625) × 813 + B − 1023 and i records already sent, the byte offset is 8 + 8i and the first start bit occurs at tick 970 + 5j + 956i. A rejection costs five clocks and a reported pair occupies 961.

## Reproduce

~~~sh
node tools/decoder.mjs --first 711 --second 1808
node tools/decoder.mjs --first 970 --second 1258 --stalls 5 --csv
node tools/decoder.mjs --frames --csv
node decoder/generate.mjs --check
node validation/decoder.mjs
python -B decoder/reference.py
python -B decoder/check.py --iv-root IV_ROOT --yosys YOSYS --pnr-root PNR_ROOT --nextpnr NEXTPNR --icepack ICEPACK
~~~

Supply the Icarus root, Yosys executable, YoWASP place-and-route package root, nextpnr-ice40 executable and icepack executable in order. Use an ASCII temporary path on Windows.

The [reference](../decoder/reference.py) enumerates constant-code regions directly. The [circuit](../decoder/decoder.sv) passed 341184 requests in 1763376 cycles with 57428 stalls in each of the RTL and generic netlist runs. Four SAT checks cover range handling, intersection, the control base case and induction. ROM contents have a separate comparison. Each board simulation ran 5.4 million clocks. All 29096 bytes and 152466 TX transitions agreed. The [archive](../validation/decoder.json) records tool versions, source hashes and three routing runs. The iCE40UP5K-SG48 design used 425 logic cells and 17 RAM blocks and met 12 MHz in all three runs. No hardware or sensor measurement has been performed.

