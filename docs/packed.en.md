# Lab 43 · Recover the voltage limit through a 16-bit port

[Open the lab](index.html?lang=en#packedLab) · [中文](packed.md) · [Pulse bound](pulse.en.md) · [Exercises 43A–43F](exercises.en.md)

![Each column on the left is one tick. The accumulator on the right subtracts one word at a time.](packed.png)

## Follow a request through ten clocks

Select **At the limit**. Profile 0 uses axial stretching, 240 µm length, a 67% travel threshold and a 25% shunt. The table stores the common voltage limit in mV for the ten paired fits in [lab 41](pulse.en.md). A width tick equals the charging R Cg₀ divided by 1024.

- Clock 0 accepts 1024 ticks and 14761 mV. The width lands at the end of block 15 and includes all 64 decrements.
- Clock 1 reads a base of 15603 with a fixed decrement of 12 per tick, leaving 14835. Clock 2 waits for the first synchronous residual word.
- Clocks 3–6 count 3, 10, 15 and 8 bits in the four words of weight 1. Clocks 7–10 count 13, 6, 0 and 0 at weight 2. Clock 7 subtracts 26 mV, leaving 14773 mV.
- Total reduction is 768 + 36 + 38 = 842 mV. The last clock returns 14761 mV. Equality passes. Changing to 14762 mV gives an inconclusive result. It cannot predict a stop.
- **Next block** increases the width to 1025. The new block starts at 14761 mV. Its first tick subtracts a fixed 11 mV and another 2 mV, leaving 14748 mV. Select **Check pulse bound** to compare with the original expression.
- **Invalid width** requests 8193 ticks at 0 mV. The circuit rejects the input and inhibits the comparator. The zero result is unusable as a limit. A valid zero width uses the 24000 mV input cap.

Click a column on the left to change width. The prefix lies to the left of the white line. Orange outlines mark the active 16-bit word. The right plot starts after subtracting the fixed term. Pick an edge or use the cursor to inspect bits, least significant first. Dark teal highlights counted ones. The CSV shows ready after each edge. Acceptance uses ready and valid immediately before the edge. The UART frame selector changes the preview alone until you select **Load frame**.

## Eight profiles and their encoding

| Profiles | Restoring model | Length µm | Travel | Shunt / Cg₀ |
| ---: | --- | ---: | ---: | ---: |
| 0, 1, 4, 5 | Stretching | 240 | 67% | 25%, 0%, 100%, 200% |
| 2, 6 | Stretching | 300 | 79% | 25%, 100% |
| 3, 7 | No stretching | 240 | 50% | 25%, 150% |

Let Vᵢ be the limit capped at 24000. Each profile has 8193 positions including zero. A block holds 64 consecutive decrements. For a positive width w, let a = floor((w−1)/64) and k = w−64a. The descriptor address is 128×profile+a.

~~~text
dᵢ = V₆₄ₐ₊ᵢ₋₁ − V₆₄ₐ₊ᵢ          1 ≤ i ≤ 64
b = min dᵢ                       rᵢ = dᵢ − b
V₆₄ₐ₊ₖ = V₆₄ₐ − kb − Σⱼ 2ʲ popcount(first k bits of plane j)
~~~

The [generator](../packed/generate.mjs) packs base, bias, depth and offset in descriptor bits 35–21, 20–15, 14–12 and 11–0 respectively. Each plane uses four words and planes start at the lowest weight. The packer eliminates identical and contained sequences, then joins matching suffixes and prefixes in descending order of overlap length. This deterministic heuristic has no optimality guarantee.

Storing 65,544 limits at 15 bits each would require 983,160 bits. There are 1024 × 36 descriptor bits. Packing reduces 4340 residual words to 3348, bringing the combined payload to 90,432 bits. Padding to 4096 words uses a total of 25 blocks of 4 Kib each. Four more store the 512 replay inputs. At least two blocks refer to each of 809 shared residual words. The most shared word serves eight blocks. Memory is assumed correct. The error control from labs 39 and 40 is outside this design.

## Verification scope

The [RTL](../packed/packed.sv) accepts an input when idle, ignores requests while busy and abandons an outstanding request on reset. Invalid requests, zero width and blocks with no residuals take one clock. Other blocks take 2+4×depth clocks, at most 26. The circuit reports a model bound and performs no switching.

[Formal checks](../packed/proof.ys) cover four combinational properties and three bounded checks over 30 steps starting in reset. The timing checks allow arbitrary data and descriptor depths 0–6. They check scheduling, quiet outputs and the comparator. Table values are checked separately. An independent Python program reconstructs every decrement by column and uses 60-digit arithmetic for the pulse factor. RTL and generic netlist each cover 1,082,341 clocks and 205,409 completed requests, including each boundary and one extra mV, invalid inputs, busy requests and 26 reset offsets.

The board demonstration exposes only TX. Its header contains PL20P001 and four big-endian 16-bit integers 512, 8, 8193 and 64. Each record contains eight big-endian 16-bit fields in order of frame ID, profile, width, voltage, limit, block, latency and status. Status 2 means invalid, 1 pass and 0 inconclusive. At 12 MHz each 8N1 bit takes 12 clocks, least significant bit first within a byte. Independent checks cover 8208 bytes and 32,322 TX transitions. Three iCE40 routes use 724 logic cells and 29 memory blocks. The lowest reported frequency is 18.18 MHz. No physical board test was performed.

## Replay

~~~text
node tools/packed.mjs --case edge
node tools/packed.mjs --case next --csv
node tools/packed.mjs --case trim --csv --block
node tools/packed.mjs --frame 468
node --test tests/packed.test.mjs
node packed/generate.mjs --check
node packed/audit.mjs
python -B packed/decimal_check.py
python -B packed/check.py --iv-root IV_ROOT --yosys YOSYS --pnr-root PNR_ROOT --nextpnr NEXTPNR --icepack ICEPACK
~~~

Supply local paths for the Icarus root, Yosys, place-and-route tool root, nextpnr and icepack in the final command. Routine offline checks only need Node.js. See the [hardware report](../packed/hardware.json) and [independent arithmetic report](../packed/decimal.json).
