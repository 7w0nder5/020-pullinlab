# Lab 46 · Can two products replace the division?

[Lab](index.html?lang=en#ratioLab) · [中文](ratio.md) · [Time bounds](duration.en.md) · [Pulse gate](gate.en.md) · [Displacement test](pulse.en.md)

![A wrong address and four bit flips produce equal products in frame 15](ratio.png)

## Start with a difference of 41

Select **Miss by 41**. Use N=128 clocks, tail B=0, RC floor r=127, profile 0 and 14663 mV. On this timing grid, the passing endpoint 14029/13920 from lab 45 can be replaced by a/b=7465/7407. The left product (N+B)b is 948096 and the right product ra is 948055. The left exceeds the right by 41, so the result is inconclusive. Select **Compare ceiling** to inspect the alternative conversions in lab 44.

Select **Recovered**. At 14762 mV the numerator of 13838/13839 exceeds the largest legal total of 8254 clocks. Use 8254/8255 instead. A request of 1024 clocks with an RC floor of 1025 gives 8453120≤8460350, so the direct comparison passes. The ceiling in lab 44 still rejects this request. Lab 46 reports a decision only. Generating a pulse still requires qualified rest, cancellation handling and actual timing.

Clock 0 captures the command. Clock 1 reads the ROM and checks the word. Clocks 2 through 15 process one bit each from most to least significant. Double the left product and add b if the current bit of N+B is set. Double the right product and add a if the corresponding bit of r is set. Each 28-bit accumulator holds up to 16383² without overflow. Clock 16 returns the response and status. The codes are 0 pending, 1 pass, 2 inconclusive, 3 invalid, 4 memory fault and 5 beyond 8 RC. Invalid input has priority over a fault, which takes priority over the horizon.

## Why a 14-bit numerator suffices

Let p/q be the passing endpoint in lab 45. Maintain a/b≤p/q<c/d and cb−ad=1. Start at 0/1 and 1/0, treating the latter as positive infinity. Advance one endpoint toward p/q by adding whole multiples of the other endpoint. Stop at exact equality or once a+c>8254 or b+d>16383.

For a legal n/r above a/b and at most p/q, the integers bn−ar and cr−dn would both be positive. Consequently

~~~text
n = c(bn−ar) + a(cr−dn) ≥ c+a
r = d(bn−ar) + b(cr−dn) ≥ d+b
~~~

At least one register limit would be violated. Thus **nb≤ra and nq≤rp are equivalent for all admissible integer inputs**. This argument applies only to that rectangle.

The [generator](../ratio/generate.mjs) partitions eight profiles at 1…24000 mV into 94 images of 2048 words, each 48 bits wide. The high seven voltage bits specify the page. A row is 256 times the profile plus the low eight voltage bits. Rows for 0 mV and values above 24000 mV carry their check bits and an invalid 0/0 payload. Exactly 93287 valid rows use a smaller passing fraction. Across all pages the count remains 1,347,025,603,148,256 passing combinations. The circuit holds a single page at a time. Page 57 covers 14592…14847 mV and uses 1412 shortened fractions.

**Match page to voltage** sets both page fields. A request outside the configured page returns status 3. Change **ROM page** separately to simulate a wrongly loaded image. **Clear faults** restores the ROM page, address mask and bit flips while retaining the configured page.

## Which faults can be detected?

Bits 0…13 store a, 14…27 store b, and 28…47 store 20 check bits. Click or press Space to toggle a bit. Orange marks the flips. The request address is trusted. The address mask affects only the memory read address. XOR the expected and received check bits to obtain the syndrome. The circuit also checks fraction ranges.

| Example | Changes | Result |
| --- | --- | --- |
| Seven detected | Bits 0,1,2,6,9,24,25 | Syndrome 32, status 4 |
| Eight missed | Also flip bit 33 | Syndrome 0, 6794/6703 becomes 6349/5679, false pass |
| Wrong row + four | Address XOR 1776, bits 0,1,3,37 | Frame 14 is inconclusive. Frame 15 receives 4830/4594 and passes |
| Wrong page + two | Configure 60, load 57, XOR 181, bits 0,2 | At 15541 mV the circuit receives 6799/6703 and passes |

Frame indices start at zero. The last case requires a changed ROM image and cannot be triggered by the address input alone in a single-page implementation. A false pass exceeds the original bound. It does not establish physical contact.

The [matrix builder](../ratio/columns.mjs) uses six-bit field arithmetic modulo x⁶+x+1 and binary columns (1,x,x³,x⁵,low bit of x⁷). Choose 20 independent columns as checks and 28 more as data. Reduce the check columns to an identity matrix and transform the 18 tag columns with the same operations. Before reduction, the within-page address occupies coordinates 7…17. The page uses 1…6 and 18. The resulting masks are compared individually with the [RTL](../ratio/ratio.sv).

For a fixed address, the 18473 syndromes of zero through three flips are all distinct. No four-flip syndrome matches any of these. Any nonempty set of at most seven flips can be split into disjoint sets of at most four and at most three. A zero syndrome would require equal syndromes of the two sets, which the enumeration excludes. The eight-bit example establishes minimum distance 8.

None of the 2047 nonzero same-page address differences matches a syndrome from zero through three flips. With four flips, 812 combinations of bits and address differences cancel. Apply each to all 2048 rows of page 57. Of the 1662976 zero-syndrome cases, 195574 fail the range check, 4 keep the same ratio, 849442 lower the limit and 617956 raise it. All 2048 addresses admit an increase. Each larger valid fraction itself supplies a timing request that previously failed. These are counts of fault combinations without a probability model.

## Scope of verification

- [Formal checks](../ratio/proof.ys) cover five combinational and eleven single-step timing properties. The XOR circuit is checked on differences for one flip, two flips, a wrong row and a wrong row plus one flip. Arithmetic checks cover a digit update and stage-specific product bounds. Higher-weight guarantees use the enumeration above. Complete products and ROM contents are checked separately.
- The [software cross-check](../ratio/scan.cpp) computes the original parity columns independently. For every valid row and all 8254 clock totals it compares the minimum RC floor admitted by both tests, for 1,584,768,000 comparisons. Weighting by request and tail multiplicities reproduces each count in lab 45.
- The [page 57 circuit](../ratio/hardware.json) accepts 37178 requests over 636553 clocks, with 16 resets during processing and 37162 responses. RTL and generic netlist checks cover products, syndrome, handshake and status on each clock. Another 510000 clocks cover 4112 UART bytes and 21172 transitions. Three iCE40 routing runs report at least 32.59 MHz with 676 logic cells, 28 RAM blocks and no DSPs. No physical board was tested.
- The header PL20R001 precedes four big-endian 16-bit integers 256, 57, 16 and 14. A 16-byte frame begins with index shifted left eight, status shifted left four and profile combined by bitwise OR. Voltage, total clocks and RC floor follow. Each of these four fields is 16 bits. Two 32-bit products complete the frame, left first. The [input records](../ratio/replay.hex) specify the faults.

~~~text
node tools/ratio.mjs --case first
node tools/ratio.mjs --case cross --csv
node tools/ratio.mjs --frame 15
node tools/ratio.mjs --case seven --bits 0,1,2,6,9,24,25,33
node --test tests/ratio.test.mjs
node ratio/generate.mjs --check
node ratio/columns.mjs
node ratio/audit.mjs
g++ -std=c++17 -O3 ratio/scan.cpp -o ratio-scan.exe
python -B ratio/scan.py ratio-scan.exe
python -B ratio/check.py --iv-root IV_ROOT --yosys YOSYS --pnr-root PNR_ROOT --nextpnr NEXTPNR --icepack ICEPACK
~~~

Use the tool paths from [lab 43](packed.en.md) for the last command.
