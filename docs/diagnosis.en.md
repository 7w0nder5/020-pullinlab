# 33 · Detecting, locating and correcting one changed reading

[Open section 33](index.html?lang=en#diagnosisLab) · [中文](diagnosis.md) · [Continuous trajectory](tube.en.md) · [Online observer](observer.en.md)

![Three one-bit corrections for the same input](diagnosis.png)

## Hide the original sequence first

Choose **Two readings late**. In the short-first run, reading 132 changes from 985 to 989. The online observer first reports a conflict at 134, a delay of 32 ticks. Diagnose the 384 edited readings using their original sample times.

| Index to change | Observed | Compatible replacements | One-bit repairs |
|---|---:|---|---|
| 132 | 989 | 984–988 | 988, 985 |
| 134 | 982 | 983–986 | 983 |

Select each one-bit repair. The page reruns the forward check from the start, then compares the repaired sequence with the known original. Changing 989 to 988 leaves one difference. Changing it to 985 restores the input. Replacing only reading 134 with 983 leaves two differences and still passes every check. The first conflict alone cannot locate this error.

- **Unique fix**. An arbitrary word error allows 18 repairs at two indices. A single flipped bit leaves just one solution, changing bit 4 in reading 1 to restore 1040 to 1024.
- **One index, two values**. Only reading 57 can change. Both 1034 and 1042 work.
- **Out of range**. Code 624 at reading 130 admits six word replacements and no single-bit correction.
- **No alarm**. A change can preserve consistency. The counts then show compatible changes under an additional assumption of one error. There is no basis to select a repair automatically.

Each cell flips a single bit independently from the original, from bit 12 on the left to bit 0 on the right. Drag the index or use the arrow keys, select a bit below the chart or type a 13-bit code. Moving the index or swapping the order preserves the chosen bit and uses bit 0 if no single bit was selected. Legend counts include all 4992 flips in the current order. **Replay in 32** loads the edited sequence and jumps to the first conflict. The long-first run starts at 384 in section 32. Here each order begins at zero.

## Keep the sample times

Use the [section 30](envelope.en.md) settings of 100 ppm cells, a 500 ppm per tick travel limit, two substeps per charge tick and an independent ±1 code allowance. Short and long samples follow the last reading by 2 and 30 ticks. Late data, clock errors and multiple faults fall outside the assumptions.

At index j propagate everything to its left up to its timestamp, omitting reading j. Propagate everything to its right back to the same point, again omitting j. Intersect the two sets. Each surviving point connects a compatible earlier path and a compatible later path. A replacement is feasible in this sampled constraint model exactly when its support intersects that set. This condition alone cannot certify the continuous mechanical equations.

The [interval implementation](../src/diagnosis.mjs) keeps disconnected components separate. At a shared endpoint both adjacent cells count, even for a singleton. The table builder checks that adjacent cells have overlapping code ranges. Range minima and maxima then give all codes for a contiguous run of cells. Merge the code ranges across disconnected position components and exclude the unchanged value. Testing the 13 bit positions identifies the one-bit subset.

The [exhaustive sweep](../diagnosis/sweep.mjs) removes one constraint j at a time without removing its timestamp. One forward and backward pass gives the allowed input bands at every other i. Count their contributions with a difference array over codes. This avoids replaying the full sequence separately for each combination of substituted code and repair location.

## Validation

| Order | Word undetected | One index | Several indices | Bit undetected | Several indices | One index, several values | Unique repair |
|---|---:|---:|---:|---:|---:|---:|---:|
| Short first | 5309 | 3136886 | 3149 | 1138 | 235 | 80 | 3539 |
| Long first | 5288 | 3136874 | 3182 | 1141 | 234 | 69 | 3548 |

The first three counts in each row cover 384 × 8191 changed words. The last four cover the 384 × 13 single-bit subset under the extra one-bit assumption. Do not add the groups. Each trial changes one index independently. Counts carry no weighting by fault probability.

The [independent Python implementation](../diagnosis/reference.py) builds bitmaps directly from charge bounds at 50 ppm spacing to include both endpoints and cell midpoints. The two programs compare repair location counts for every substitution and 13-bit correction masks at every index for every flip. A zero marks a conflict-free substitution in the count stream. The [report](../diagnosis/reference.json) includes digests of both complete streams per order. Rerunning Python needs NumPy.

```sh
node tools/diagnosis.mjs --case late
node tools/diagnosis.mjs --order AB --id 132 --bit 2 --csv
node tools/diagnosis.mjs --order BA --map --csv
node diagnosis/sweep.mjs
python -B diagnosis/reference.py
node --test tests/diagnosis.test.mjs
```

The repairs CSV has one row per compatible word change. Only single-bit repairs have a nonempty `bit` field. The flips CSV covers all flips in the selected order. The page and CLI summary show at most eight one-bit solutions. Project format `PullInLab/28` stores `order`, `id` and `code` under `diagnosis`.
