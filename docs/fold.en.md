# Section 40 · Reject three and four flips in the same word width

[Workbench](index.html?lang=en#foldLab) · [中文](fold.md) · [Original lookup](guard.en.md) · [Wiring search](../fold/search.mjs) · [Hardware report](../fold/hardware.json)

## Compare the same flips

Choose **Triple**. The request and read address are 935, the input is 9958 mV and the original limit is 9957 mV. Flips at positions 1, 4 and 5 cause both decoders to change overall parity. The original decoder still recovers tag 935 and falsely passes the step. With all taps in place the recovered tag is 679, so the address check blocks the output. Add a flip at 31. Both parity checks now agree and the wired design still blocks the word.

- Disconnect V1 → T8. The minimum same-address distance drops from 6 to 4. Four quadruples collide and one falsely passes. Each quadruple has four triple preimages. Reconnect everything and disconnect V8 → T3 to see 12 false passes from triples.
- Choose **Five flips**. Positions 5, 8, 16, 28 and 31 change. The decoder flips position 1 and reaches another valid word at this address, encoding 9959 mV.
- Choose **Wrong word + three**. Request 935, read address 951 and flip 1, 2 and 16. The decoder outputs 11109 mV. The same-address guarantee excludes this fault.

Voltage and tag bit indices start at zero. Storage positions run from 1 through 31 as in section 39. Editing taps changes both encoding and decoding. You can import two assigned addresses, the step and the fault mask from section 39. The bottom four table rows use the selected address pair. The full-table panel compares the direct design to all taps at the original request limit plus 1 mV.

## Why 15 taps suffice

Keep the original check positions, bit order and 14 voltage bits v. Store the 11-bit address a XOR F(v). Each column of F identifies the tag bits to which a voltage bit contributes. To recover the address, XOR the stored tag with F of the decoded voltage. For two words at a fixed address, the difference depends only on their voltage difference.

Overall parity rules out odd distances and distinct check columns rule out distance two. Among all quadruples of 31 positions, 1,085 have column XOR zero. Project each support onto the voltage and tag bits to obtain a difference (v,t). A same-address collision occurs exactly when F(v) = t. The original zero map leaves 189 collisions. Full wiring avoids equality for all 1,085 constraints. Enumerating 16,383 nonzero voltage differences gives minimum weight 6 with 105 differences at that weight.

A triple that escapes the parity checks leads the decoder to change one additional distinct position. The remaining difference has weight four. A quadruple that passes the checks also leaves weight four. Full wiring therefore corrects a single flip and blocks two to four flips at the correct address. At an incorrect read address the guarantee covers up to two additional flips. The request, decoding logic and comparator must remain intact.

## Minimum tap count in this layout

Count the ones in F. Allow only linear XOR contributions from voltage bits to the tag. Keep the original check columns and physical bit layout.

1. Each voltage bit except V10 admits a weight-four collision changing only that voltage bit and no tag bits. Each of these 13 bits needs a connection.
2. If V10 has no tap, each of V11, V12 and V13 conflicts with all 11 one-tap choices. Each then needs at least two taps, bringing the minimum to 16 in this branch.
3. Otherwise 14 connections require exactly one tap per voltage bit. JavaScript visited 80,394 search nodes and Python visited 96,552 in a different order. Both excluded that assignment. The 15-tap design connects at most two voltage bits to any tag bit.

The minimum applies to this layout and class of maps. Logic cell usage and routing delay require separate measurements.

## False passes and resources

The [C++ enumeration](../fold/count.cpp) reads both ROMs. It decodes all 4,495 triples and 31,465 quadruples for 1,422 populated read addresses, totaling 102,270,240 corrupted words across both designs. Only the request equal to the recovered tag can pass the tag check. Count false passes at the original limit for that request plus 1 mV. An [independent reconstruction](../fold/audit.mjs) derives triples and quadruples from weight-four collisions and compares every row of the [full table](../fold/counts.csv).

| Addresses | Direct triples | Wired triples | Direct quadruples | Wired quadruples |
|---|---:|---:|---:|---:|
| Same | 453392 | 0 | 113348 | 0 |
| Different | 1703280 | 1933772 | 425820 | 483443 |

Triple counts with a different read address rose at 1,050 requests, fell at 361 and stayed equal at 11. These counts assign no probabilities to the faults and do not establish a device failure rate.

The [generator](../fold/generate.mjs) retains the section 39 replay stimulus, clocking and 31-bit ROM width. The header is `PL20G002`. Only frames 5 and 10 change their response fields. Frame 10 flips six bits and changes from range to tag rejection. Each simulation checked 1,086,098 ticks including every triple and quadruple at ten addresses. The serial traces each contain 32,168 transitions. Ten SAT checks include relative error proofs for triples and quadruples. An error mask suffices because the checks and recovered tag are linear in differences and the correction location depends only on that mask.

The lowest of three iCE40 route frequencies fell from 24.23 to 22.54 MHz against a 12 MHz constraint. Logic cells increased from 470 to 479 with 25 RAM blocks in both designs. Compile the two RTL designs separately as they share module names. These are offline results.

~~~sh
node tools/fold.mjs --case other
node tools/fold.mjs --case cut --csv
node tools/fold.mjs --csv --all
node fold/generate.mjs --check
python -B fold/distance.py
node fold/audit.mjs
node --test tests/fold.test.mjs
python -B fold/check.py --help
g++ -std=c++17 -O3 fold/count.cpp -o count
~~~

Run the compiled program from the repository root for the full CSV on standard output. The interactive collision CSV includes storage positions, decoded limits and pass flags in each design. Limits above 12000 mV still count in the distance analysis and are blocked at the decision stage.

