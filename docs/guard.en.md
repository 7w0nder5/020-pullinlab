# Section 39 · Can a memory error raise the voltage limit?

[Workbench](index.html?lang=en#guardLab) · [中文](guard.md) · [Material bounds](robust.en.md) · [RTL](../guard/guard.sv) · [Report](../validation/guard.json)

## Reproduce a false pass at address 935

1. Select **One flip**. Position 3 is inverted. The five-bit syndrome S equals 3 and parity is odd. The circuit restores position 3 and outputs 9957 mV.
2. Toggle position 1 as well. S becomes 2 and parity is even. The circuit blocks the output even if you lower the step to zero.
3. Select **Wrong address**. The checks agree but tag 936 differs from request 935. The status is 3.
4. Select **False pass**. The XOR of positions 1, 4 and 5 is zero. The circuit changes overall parity at position 31, leaving a corrupted voltage bit. The limit rises from 9957 to 9959 and the circuit passes 9958 mV. Follow **Material pairs** to inspect the original limit and the margins of the ten fits.
5. Select **Blocked triple**. Positions 1, 2 and 28 yield S = 31. This shortened code has no check column with that number, so the circuit rejects the word.

Orange marks the injected errors. Underlines mark circuit changes. Edit the software inputs above the word. The archived frame retains the 16 bytes reproduced by both simulations. Select **Reload frame** to return to them.

## Positions and timing

Address = `(9m + (L−220)/10) × 79 + A−1`. Set m to 0 without stretching or 1 with stretching. L is the length ceiling in µm from 220 to 300 in steps of 10. A is an integer percentage from 1 to 79. Each word stores the minimum of the ten section 38 limits at a shared travel bound. The 626 spare words contain the valid encoding of tag 2047 and value zero.

Position 1 is the least significant bit. Positions 1, 2, 4, 8 and 16 hold even check bits. Fill the other positions in increasing order with a 14-bit limit in mV and an 11-bit address tag, low bit first within each field. Position 31 holds overall even parity and contributes zero to S. XOR the numbers of the set positions among the first 30 to obtain S. For odd parity and S between 1 and 30, flip the indicated bit. For odd parity and S = 0, correct overall parity. Apply the following conditions in order.

| Status | Condition | Output |
|---|---|---|
| 4 | Request above 1421 or step above 12000 mV | Block |
| 2 | Even with nonzero S or odd with S = 31 | Block |
| 3 | Tag differs from request | Block |
| 5 | Decoded limit above 12000 mV | Block |
| 1 | Single-error correction | Compare step to limit |
| 0 | Checks agree | Compare step to limit |

A block clears both the output limit and pass flag. The comparator includes equality. The core accepts one request per cycle and responds after edge t+1 to a request sampled at edge t. Synchronous reset cancels pending work and clears the response. An invalid cycle inserts a bubble. Test inputs allow a different read address and a 31-bit fault mask. The request, comparator and logic must remain intact. A pass refers only to a sufficient condition in the ideal voltage step model.

## Scope of verification

The [formal properties](../guard/properties.sv) use the zero checks of an encoded word and the linearity of fixed XOR columns. This reduces the syndrome of a corrupted word to the syndrome of the error mask. Eight SAT checks cover neutrality, clean words, single and double errors, address mismatch, range, valid output and idle output. The final two properties cover the output stage only. Separate simulations check ROM content, request timing and the serial stream.

RTL and generic netlist each ran 726,498 ticks and gave 726,358 responses. Tests included 44,082 single flips, 661,230 double flips, 15,642 single-bit read-address substitutions and 31 reset cancellations. The iCE40UP5K replay design used 25 RAM blocks and 470 logic cells. Placement seeds 1 through 3 achieved 25.11, 24.23 and 24.97 MHz against a 12 MHz constraint. All results come from offline tools.

The triple sweep uses the requested address for the read. Of the 4,495 patterns at 935, the circuit blocks 3,827, raises the limit for 148 and lowers it for 520. At 9958 mV there are 148 false passes. Each pattern counts once. Counts do not estimate device failure probabilities.

## Serial replay

The 12 MHz clock supplies 12 ticks per bit at 1 Mbaud, 8N1 with the low bit of each byte first. Counting from zero, the first start bit begins at tick 9. A 16-byte block lasts 1920 ticks with a three-tick gap between blocks. The header is ASCII `PL20G001` followed by four unsigned big-endian 16-bit values 512, 1422, 31 and 1. Each of the next 512 records contains eight big-endian 16-bit fields.

| Field | Contents |
|---|---|
| 0 through 3 | Frame, request, read address and step in mV |
| 4 and 5 | Upper and lower halves of the flip mask |
| 6 | Output in mV |
| 7 | S in bits 9 through 5, odd flag in bit 4, status in bits 3 through 1 and pass in bit 0 |

The [TX edge archive](../validation/guard-edges.gz) contains little-endian 32-bit tick numbers after decompression. Both circuits produced 32,176 edges in 990,000 ticks with 3,495 trailing idle ticks. The audit reconstructs all 8,208 bytes from these transitions.

```sh
node guard/generate.mjs --check
node guard/audit.mjs
node --test tests/guard.test.mjs
node tools/guard.mjs --frame 5
node tools/guard.mjs --csv
node tools/guard.mjs --case next --triples --csv
python -B guard/check.py --help
```

Setting `--request` also sets the read address. Override it with `--source`. Other inputs include `--mv` and a decimal `--flips`. The triple sweep generates its own masks. The full rerun needs Icarus Verilog, Yosys, nextpnr-ice40 and icepack. Pass their paths as shown in the help text. By default the script compares against the archive. Use `--write` to regenerate the report.

