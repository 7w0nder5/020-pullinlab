# 34 · Revisit a single tick from the endurance run

[Open section 34](index.html?lang=en#enduranceLab) · [中文](endurance.md) · [Engine](../endurance/README.md) · [Controller](../rtl/cutoff_controller.sv)

![One waveform, the outputs and the five-hour minute log](endurance.png)

## From tick 2 to tick 513

Select **Delay 511**. N, T and D above the waveform are the active hold length, threshold and cut delay. Only the specified reset and arm events set the active configuration. Configuration pins may vary on later ticks.

1. Select **2 TRIP** for the first alarm. D is 511. Select **513 CUT** and step back with the arrow keys. The cut stays low at 512 and rises at 513. Only 449 samples have been accepted. While VALID is low, sampling pauses and the cut delay advances.
2. Choose **Index 255**. Tick 257 accepts sample 256 and stores index 255. The next valid sample raises overflow. Select **First overflow** to compare the order of overflow and the first alarm in another block.
3. Choose **Rearm**. Tick 2 triggers, but ARM at tick 4 cancels the deadline. There is no cut at tick 513.
4. Enter block offset 16. The two software models compared this block. The page can regenerate it. The RTL column is blank because it falls outside the hardware sample. Select minute 300 and thread 1 for the last sampled block of that thread.

Ticks and thread IDs start at zero. Active minutes start at one. Selecting a minute and thread loads its last complete block at that snapshot. Entering a block manually locates the first snapshot containing it. The timestamp belongs to the snapshot. Individual block start times were not recorded.

## The inputs differ at tick 2. Why do the cuts coincide?

![Run lengths diverge at tick 3 in the two streams](endurance-main.png)

Choose **9 h main** and **Delay 511**. Each run has its own seed and counter range. Equal offsets select the same scenario. **First input difference** takes you to tick 2. Both samples are 1536. The pins that differ are `hold_minus_one`, `threshold` and `delay_ticks`. Neither controller latches a new configuration at that tick. Both retain N = 1, T = 1536 and D = 511 from tick 1 and trip at tick 2.

Select **First output difference**. At tick 3 the main sample of 8157 exceeds the threshold, while the control sample of 1500 falls below it. Run lengths are 1 and 0. The latched alarm and cut deadline stay the same. Select **Overflow** to visit the differences from tick 294 through 300. Both runs reach 449 accepted samples and cut at tick 513. Select any field to cycle through its differing ticks.

| Offset | Input ticks differing | Output ticks differing | First differing output tick | Observation |
|---:|---:|---:|---:|---|
| 2 | 2,046 | 633 | 3 | Run lengths differ on 628 ticks and overflow on 7, with 2 ticks in common |
| 7 | 2,046 | 10 | 291 | Only overflow differs. Rearming at tick 4 cancels the pending cut |
| 10 | 2,047 | 2,041 | 5 | Alarm and first index diverge at tick 11, then cut state at 201 |

The comparison uses seven input pins and six outputs after each edge. Multiple differing outputs on one tick count once. **Pair CSV** includes both counters, workers, minutes, sampling flags, active configurations, accepted counts and pin values. Import `control_counter` and `main_counter` as text. Across runs you are comparing responses to different inputs. Within each run the two software models get the same inputs.

### Shared offsets and circuit samples

Main worker i visits offset i + 6k, with k starting at zero. That is local block ⌊i/2⌋ + 3k on control worker i mod 2. Intersect these sequences up to the completed count on each worker. Main block numbers equal offset b and the counter is 2048b + j. Control uses the disjoint number range below.

Of 559,808,241 shared offsets, 16 have circuit traces in both runs, 588 in main alone, 600 in control alone and 559,807,037 in neither. Exactly the first 16 scenarios have both traces. Switching runs preserves a shared offset and tick. If the requested run did not complete the block, a notice explains the return to the delay example.

## What was compared

| Scope | Input size | Evidence |
|---|---:|---|
| Full main run | 3,014,455,613 blocks, 6,173,605,095,424 ticks | Two software models compared all six outputs at each tick with no recorded mismatch |
| Main circuit sample | 3,256 blocks, 6,668,288 ticks | C++ replay, JavaScript reconstruction and separate simulations of RTL and the generic netlist |
| Full control run | 559,808,241 blocks, 1,146,487,277,568 ticks | A C++ register model and a separately coded event and deadline model compared six outputs at every tick, with no recorded mismatch |
| Control circuit sample | 616 blocks, 1,261,568 ticks | The C++ program replayed each block, JavaScript reconstructed the inputs and outputs, and Icarus simulated both the RTL and Yosys generic netlist |
| Injected fault | Tick 2 in the first self-test block | Changing the threshold comparison from inclusive to strict made the models disagree at sample value 1536 |

The six outputs are run length, alarm, first trip, first sample index, overflow and cut. The control subset includes the first 16 scenarios and the last blocks of both threads at each of 300 snapshots. Each tick uses the 17-bit [testbench layout](../stress/replay_tb.sv), stored low byte first in three bytes. The control subset has 556 first trips, 881448 ticks with the alarm high and 779069 ticks with the cut active. The sample is deterministic. Adjacent ticks are correlated, so independent-trial fault estimates do not apply. No physical board was used.

The [minute log and checkpoint](../stress/control.gz) cover a control run started at 16:25:40 UTC on 28 December 2026. After the tenth snapshot at 16:35:40 the process stopped. It resumed from its checkpoint at about 16:41:41. The next snapshot was at 16:42:41 and the run finished at 21:31:41. Active time totaled 18000.0496987 seconds, excluding about 361 seconds of downtime. The two process CPU totals add to 35843.09375 seconds. The chart divides the increase in simulated ticks by the increase in active time. These rates measure software throughput. FPGA clock frequency requires separate timing analysis.

The [main log and checkpoint](../stress/main.gz) share the start and the interruption after minute 10 with control. The last main snapshot was at 2026-12-29T01:31:41Z. Active time was 32400.05082 seconds. CPU time summed to 193251.65625 seconds across both processes. Workers 0 through 5 completed 499589970, 506214727, 499058479, 504947467, 498421190, 506223780 blocks respectively. The two runs overlap in time. The 3,256 main samples include the first 16 blocks and the last block of each of six workers at each of 540 snapshots. The sample recorded 3,059 first trips, 4,834,250 high alarm ticks and 4,262,448 high cut ticks. In the first 32,768 ticks shared by the two runs, outputs differed on 18,611 ticks.

## How short can the replay be?

Expand **Shortest replay**. A controller can latch a delay of 511 ticks, then receive a reset before the cut. How short can the replay be if both runs must actually reach the cut?

![Seven retained prefixes and the integer lower bound with both options enabled](prefix.png)

| Requirements | Minimum per run | Ticks across both runs | Blocks per run |
|---|---:|---:|---:|
| Cover all 20 counters in each run | 280 | 560 | 5 |
| Also see a difference on each of the six outputs | 565 | 1,130 | 6 |
| Add only the two actual cuts after 511 ticks | 792 | 1,584 | 6 |
| Both extra requirements | 807 | 1,614 | 7 |

**Start with both boxes clear.** Keep 4, 260, 5, 5 and 6 ticks at offsets 1, 3, 6, 7 and 8 respectively. Offsets 6 and 7 trip at tick 2. Reset or rearming cancels the old deadline at tick 4. The original `delay_511` counter checks ARM and the delay pins. Similarly, `hold_16` checks the hold configuration at arm time. Neither requires the action to finish.

**Require the actual cuts.** Choose offset 2. The segment starts with reset at tick 0, trips at 2 and cuts at 513, requiring 514 ticks. The optimizer can also shorten offset 1 from four ticks to two, so the total increases by 512. With both boxes checked, the solution uses offsets 1, 2, 3, 6, 7, 8 and 11 for 2, 514, 260, 16, 5, 6 and 4 ticks. The six differing outputs can occur at different ticks.

Only offsets 0 through 15 have circuit samples on both sides. For each offset, take at most one uninterrupted prefix starting at tick 0. Both runs use the same offsets and lengths. Each run separately covers the 20 counters of the [C++ engine](../endurance/controller_endurance.cpp). Each prefix includes its own reset. **The minimum applies only to this domain.** Changing the inputs, observables or rules for skipping ticks changes the problem. Projects preserve the run, offset and tick. The two coverage switches are temporary. Export the CSV to keep the selected sequences.

### Checking minimality

The [solver](../src/prefix.mjs) tracks sets of covered goals. For each offset it can skip the block or retain one prefix. For each resulting set, it keeps the shortest total length and counts ties. Extending a prefix without gaining any new goal only increases cost, so there are just 162 lengths to consider across the 16 offsets. Each problem has one optimal solution.

The panel also displays a lower bound that can be checked separately. Assign nonnegative integer weights to goals, taking omitted weights as zero. For every prefix, the sum of the weights it covers is at most its length. Every complete plan must cover each goal at least once. Adding these inequalities shows that total length must be at least the sum of all weights. For the final row this sum is 807, matching the replay length. [Tests](../tests/prefix.test.mjs) check all 16 × 2,048 nonempty prefixes for each requirement set. The weights were found by linear programming. Routine checking uses integer arithmetic.

### From CSV to the circuit

```sh
node tools/prefix.mjs
node tools/prefix.mjs --wait
node tools/prefix.mjs --differences
node tools/prefix.mjs --wait --differences --csv
node validation/prefix.mjs
node --test tests/prefix.test.mjs
```

By default the CLI lists segments, goals and weights. With `--csv`, it writes main followed by control, including inputs, outputs and original counters. Each prefix restarts at tick 0. Before export the selected blocks are checked against the stored circuit outputs.

The [hardware check](../stress/prefix.py) verifies CSV row order and counter values. It packs each tick into 64 bits. Bits 0–41 contain inputs, bits 42–58 contain six expected outputs and bit 59 marks a segment start. The [testbench](../stress/prefix_tb.sv) runs consecutive segments with no extra reset. The four replays total 4,888 ticks per implementation, both RTL and generic netlist. Each must also reject eight damaged inputs. These omit the first reset, flip one bit in each of the six expected outputs separately at the last tick, or drop the last byte. These replays reuse sampled clocks and do not add endurance time.

The [offline check](../validation/prefix.mjs) recomputes the plans and digests of both the CSV and binary vectors against the [stored report](../stress/prefix.json). It skips synthesis. For new circuit simulations, run `python -B stress/prefix.py --help` to see the Icarus and Yosys path options.

## Reconstructing block IDs

The control block number is 2⁴⁸ plus offset b. The global counter at tick j is 2⁶³ + 2048b + j. The page uses integer arithmetic. Import the `counter` column as text in a spreadsheet. Thread 0 completed 277966049 blocks at even offsets and thread 1 completed 281842192 at odd offsets. The last offsets are 555932096 and 563684383. For example, 555932098 is unfinished while 555932099 is complete. Project `PullInLab/29` stores `profile`, `offset` and `tick` in `endurance`.

```sh
node tools/endurance.mjs --case delay
node tools/endurance.mjs --offset 7 --tick 513 --csv
node tools/endurance.mjs --minute 300 --thread 1 --tick 2047
node tools/endurance.mjs --minutes --csv
node tools/endurance.mjs --profile main --minute 540 --thread 5 --tick 2047
node tools/endurance.mjs --profile main --offset 2 --tick 3 --compare
node tools/endurance.mjs --offset 7 --compare --csv
node tools/endurance.mjs --coverage
node validation/stress.mjs
node --test tests/endurance.test.mjs tests/endurance-pair.test.mjs
```

The [offline audit](../validation/stress.mjs) checks the full report digest, source files, thread strides and scenario counts throughout the log, checkpoint totals by thread, 128 self-test blocks and all 3,872 sampled blocks. The routine audit skips the two full endurance runs. Coverage fields `threshold_equal`, `threshold_below` and `threshold_above` count VALID ticks with fixed input values of 1536, 1535 and 1537. Reset and arm can coincide with VALID.

A fresh hardware replay requires Icarus, Yosys and the C++ executable. On Windows follow the [build instructions](../endurance/README.md), then use `python -B stress/check.py control --help` to inspect path arguments. Use `main` for the other run. The default checks archived evidence. The `--write` flag replaces it.
