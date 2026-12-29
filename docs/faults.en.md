# Can a valid record contain a wrong value?

[Section 24](index.html?lang=en#faultLab) · [Receiver pulses](link.en.md) · [中文](faults.md)

## Start with one sample

1. Choose **One fewer sample**. Byte 15 of record zero changes from 0x0F to 0x0E. The first trip index, 11, is still below 14. The parser accepts the record.
2. Inspect the ten records. The first supplies the reference. Slot 1 gives the first discrepancy. All nine later records differ from the reference, although only one bit changed.
3. Choose **Last record**. The discrepancy first appears at slot 9 and the group output includes the last comparison.
4. Choose **Common change**. All ten counts become 14. The group mask stays zero. Choose **Original byte in 23** to check the original count of 15.

## Denominators and error positions

Map rows are byte offsets 0–15 within a record. Columns run from D7 down to D0. Each cell counts parser passes when just that bit is changed in each of the 5,120 records separately. Orange marks the selection. **Next parser pass** searches cyclically for a record where the same edit passes and switches to a single edit. The arrow keys move through either the map or the group.

| 5,120 × 128 individual bit flips | Count | Fraction |
| --- | ---: | ---: |
| Invalid fields, E4 | 614,556 | 93.7738% |
| Valid fields out of order, E5 | 17,384 | 2.6526% |
| Parser accepts, group detects | 23,420 | 3.5736% |
| Parser and group both accept | 0 | 0% |

Of the 23,420 parser passes, 6,440 change the final run length in byte 12 and 16,980 change the sample count in byte 15. Only eight positions in these two rows have any parser passes. The table excludes common flips, header bits, start and stop bits and idle gaps. The fractions describe the enumeration. Physical bit error rates require measurements.

Record f starts at byte 8 + 16f and ends at 23 + 16f. The parser reports a field or ordering error only after the last byte arrives. Sync is then lost. Remaining records in that group are marked unprocessed. Each experiment starts from the correct history for the selected group.

## Why compare ten records?

The [transmitter](../fpga/generate.mjs) replays delays 0, 8, 16, 24, 32, 48, 64, 96, 128 and 256 for each case, phase and rule. Delay changes the control result. The observation sequence always comes from the same ROM. The [checker](../integrity/consistency.sv) stores 40 bits from the first record and compares each of the remaining nine with it. The group mask accumulates differences.

| Decimal weight | Compared field |
| ---: | --- |
| 1 | Final run length, 5 bits |
| 2 | Accepted sample count, 8 bits |
| 4 | First trip tick, 16 bits |
| 8 | First trip sample index, 8 bits |
| 16 | Low three flag bits for alarm, overflow and first trip seen |

The checker excludes cut tick and cut flag. Only the first difference pulses. The complete group mask becomes valid after ten records. The checker consumes records one clock after the parser asserts valid. A new sync or parser error discards a partial group. This detects disagreement without choosing which record to trust or correcting a value.

## Reproduction and evidence

~~~sh
node tools/faults.mjs --frame 0 --offset 15 --bit 0
node tools/faults.mjs --frame 9 --offset 15 --bit 0 --csv
node tools/faults.mjs --repeat
node tools/faults.mjs --grid --csv
node validation/faults.mjs
node --test tests/faults.test.mjs
~~~

The `fault` object in `PullInLab/19` stores `frame`, `offset`, `bit` and `repeat`. Group CSV contains ten rows with the original and changed bytes and fields decoded from the edited data. The `processed` column identifies the records the parser reached. Map CSV sorts by ascending byte offset and then bit.

- The [fault bench](../integrity/fault_tb.sv) copies synchronization state, byte count, shift register and expected coordinates from an unmodified reference parser at a record boundary. A second instance receives all 16 edited bytes in sequence. For accepted edits, the checker receives that output together with the other nine original records. The [archive](../validation/faults.gz) stores three bytes per trial for parser code, group mask and first differing slot. A zero slot denotes no difference. Injection takes place at the parser input.
- The [pin bench](../integrity/check.py) replays original timing and seven short controls. RTL and generic netlist agree. The original stream yields 512 groups with no false alerts. A change in byte 12 and another in byte 15 in separate records yield mask 3. After E4 or E5 on the closing record, only one group completes from a fresh header and ten clean records.
- The [formal reference](../integrity/consistency_proof.sv) uses bitwise union and intersection with a one-hot counter. Reset establishment and single-step induction both pass, allowing arbitrary pauses and restarts. The proof concerns synchronous two-state checker inputs. The parser establishes record order.
- The [offline audit](../validation/faults.mjs) checks the [fault report](../validation/faults.json), [integrated report](../validation/consistency.json) and [netlist and event logs](../validation/consistency.gz). All single-bit results agree. A separate computation compares adjacent records and matches every logged event. Synthesis yields 394 generic cells. No board measurements were used.

With Windows Icarus and Yosys, use these commands in the project root. Add `--smoke` for the first 12 records or the seven short sequences respectively.

~~~sh
python -B integrity/faults.py --iv-root <Icarus-root>
python -B integrity/check.py --iv-root <Icarus-root> --yosys <yosys-executable>
~~~
