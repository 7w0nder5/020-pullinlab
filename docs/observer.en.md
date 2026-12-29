# 32 · Online position observer

[Open section 32](index.html?lang=en#observerLab) · [中文](observer.md) · [Motion limits](envelope.en.md) · [Continuous trajectory](tube.en.md)

![A short reading in the gap between two reachable intervals](observer.png)

## Why record 786 conflicts with its history

Records start at zero. Choose **Inside the gap** and go back one record. Long code 1812 leaves [775300, 778500] and [795900, 800000]. Positions are in parts per million of the original gap.

Advance one record. Two ticks allow ±1000 ppm of travel. The expanded intervals are [774300, 779500] and [794900, 800000]. Short code 644 permits [787700, 789800], which intersects neither interval. Storing only the outside limits would admit an extra band 2100 ppm wide.

1. Try any code from 637 to 656. Each falls inside the gap.
2. Type 625 and select **Replace once**. The right branch survives. Compare the serial and software words. Orange marks the differences.
3. Choose **After conflict**, go back to record 776, check **Restart here** and apply. Record 777 becomes feasible. Record 778 already starts a new run.
4. Choose **Bad code**. Replacing record 130 with 624 changes every record through 383. Export the CSV and count 254 entries in the `changed` column.

Each edit replaces the previous edit. Moving the cursor preserves the edit. A new start sets the pair origin and keeps the pulse type at that position. Project format `PullInLab/27` stores `id`, `edit`, `code` and `reopen` under `observer`. The browser and CLI recompute changes in software. The serial words always show the original simulation.

## Why two intervals suffice

The [circuit](../observer/observer.sv) implements the section 30 forward pass with a 500 ppm per tick cap, 100 ppm cells, two charge substeps per tick and ±1 code independently on each reading. A one-tick reset separates charges. Expand by ten cells on the way to short A or 150 on the way to long B, clip to 0–8000 and intersect with the new reading. The intervals are closed. Even one surviving endpoint counts. Width is the sum of upper minus lower endpoints. A singleton has zero width, so use status and component count to distinguish it from an empty result.

- Every A code from 625 to 1025 has one band. Among B codes 1023–1856, only 1811 and 1812 have two bands. Their right branches begin at 7998 and 7959 cells respectively and end at 8000.
- The two gaps measure 25500 and 17400 ppm. They remain open after expansion by 1000 ppm on each side. The [generator](../observer/generate.mjs) checks 401 × 2 intersections. An A band can hit at most one expanded branch. Conditioning on earlier readings can only shrink the branches.
- Thus B follows at most one interval and can output at most two. An expanded A interval touching both B branches necessarily covers both inner endpoints. Earlier readings can then affect only the outer ends. A subsequent A band lying wholly inside the remaining gap yields a false acceptance under a convex hull.
- Try each of the 401 short codes after each of 33 split opening AB pairs and both split B starts. The 11 cases with 1811 incorrectly admit 630–662. The 24 cases with 1812 incorrectly admit 637–656. This totals 843 of 14035 decisions. The count has no weighting by physical likelihood.

The core accepts consecutive `sample_valid` inputs. A request at edge t gives a result marked by `out_valid` just after edge t+1. Idle cycles preserve the sequence. Synchronous reset cancels a pending result. Assert `begin_run` on the first sample. Only that signal enables `long_first`. Status 0 means feasible, 1 out of range, 2 incompatible and 3 blocked by prior history or still awaiting a start. An empty history stays empty until a new start. Feasibility is a necessary test. If the speed assumption fails, the circuit can exclude the true position.

## Replay and evidence

The [board wrapper](../observer/board.sv) uses CLK and TX on iCEBreaker for offline playback at 12 MHz, 8N1, 12 ticks per bit. The first start bit begins at tick 9. Each block holds 16 bytes. Block starts are 1923 ticks apart. The header contains ASCII `PL20O001` followed by four big-endian 16-bit integers 800, 500, 100 and 2. Each record then contains eight big-endian 16-bit words shown in hexadecimal.

| Word | Contents |
|---|---|
| 0–1 | Record index and reading |
| 2 | Bits 7 through 3 encode start, long first, current long, second in pair and split. Bits 1–0 encode status. Other bits are zero |
| 3–6 | Lower and upper endpoints of the first and second intervals in 100 ppm units. Absent intervals use zeros |
| 7 | Sum of widths in 100 ppm units |

The first two runs replay 384 readings per order from section 31. The last 32 exercise boundary cases. RTL and generic netlist each cover 1,582,257 core clocks including 334,434 in-range pairs per order, 1,170 combinations of motion and offsets, and 256 cancellations by reset. A separate serial run checks 1,550,000 ticks, 12,816 bytes, 46,992 transitions and 9,671 idle ticks after the final stop bit. The [report](../validation/observer.json) records five SAT checks, 724 logic cells, 15 RAM blocks and 21.14–22.04 MHz across three placements. The [properties](../observer/properties.sv) cover set operations, status, output shape and sequencing. Generation assertions check the ROM structure separately. Full-system evidence comes from simulation. No physical board or analog interface was connected.

```sh
node tools/observer.mjs --case hole
node tools/observer.mjs --id 777 --edit 776 --code 1024 --reopen
node tools/observer.mjs --case corrupt --csv
node observer/generate.mjs --check
node validation/observer.mjs
node --test tests/observer.test.mjs
```

The last two commands check archived evidence and source files without synthesis tools. For a fresh hardware run use `python -B observer/check.py --help` and supply local paths to Icarus, Yosys, nextpnr, icepack and their support directories. The default run compares simulations and transitions. The `--write` flag replaces evidence. The separate archive audit checks the entire report digest including placement results.
