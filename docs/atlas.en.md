# How many stops does a different rule avoid?

[中文](atlas.md) · [Open section 13](index.html?lang=en#atlas) · [ID mapping](comparison.en.md) · [Single-sample changes](sensitivity.en.md)

A requires four consecutive codes of at least 1504. B requires one code of at least 1696. With a delay of 0.625 µs and R C₀ of 0.3125 µs, B avoids 70,705 stops seen under A and adds 59,714. This leaves 10,991 fewer stops. Each comparison keeps the driven path, sample codes and phase fixed.

![The matrix reports net changes. The bars separate both directions by rise time.](atlas.png)

## Find the crossover

1. Under the default matrix select rise time. At 3.25 periods choose **Previous**. At 3.00 periods B avoids 1,768 stops and adds 1,603. At 3.25 periods it avoids 1,650 and adds 1,757. Each group contains 262,144 pairs.
2. Choose **Added #23248** in the main readout. Section 11 rebuilds the original trace at phase 14. Check why clock 21 makes B wait one more sample. In section 12 increase 1695 to 1696 to prevent the stop.
3. Return to the top left cell in 13. With no delay and instantaneous voltage removal B avoids 2,161,581 stops and adds none. At the bottom right, delay and R C₀ both reach 1.25 µs. B avoids just 546 and adds 314,533. Restricting the voltage, damping or phase changes these totals.

## Denominators

The full grid has 262,144 paths and 32 phases per path. Each cell classifies 8,388,608 pairs. In the default cell both policies stop in 3,845,632 pairs and neither stops in 4,412,557. Signs and colors report B minus A. The readout separates both directions. On narrow screens M denotes millions. Select the cell for the exact difference. Replay buttons use the lowest matching path ID and then the lowest phase.

Rise and voltage each have 32 levels. The damping plot groups eight levels at a time and clips groups at the filter boundaries. Bar heights show counts. Select a bar for its denominator. Phases share the same driven motion. These outcomes cannot estimate production failure rates. Counting the same paths under more policies or loads does not add independent devices.

## Independent checks

The [archive](../validation/atlas.gz) holds 22,282,240 unsigned 32-bit words. Eight ASCII bytes `PL20MAP1` precede 86 little-endian offsets delimiting 85 columns. Two parallel arrays store the word values and positive run lengths. Each column orders the grid by rise time, voltage and damping. Swap the last two axes to reconstruct path IDs. The 89,128,960 bytes in ID order have checksums per 256 paths. The same archive is embedded in the offline page.

The [report](../validation/atlas.json) compares the production solver at 1,024 and 2,048 steps per period with an independent fifth-order C++ scheme at 2,048 and 4,096. All four runs match across all 1,024 blocks. With sustained drive, 144,124 paths reach the stop. Four policies, four delays and four loads give 536,870,912 stop flags. NumPy and JavaScript count six policy pairs under each of 16 load and delay combinations. Agreement of the flags does not establish pointwise equality of the continuous curves.

```sh
node tools/atlas.mjs --csv
node tools/atlas.mjs --riseMin 13 --riseMax 13
node tools/atlas.mjs --delay 64 --load 64 --phase 31
node validation/audit.mjs
python -B validation/atlas.py
```

The first four commands only need Node.js. The final command uses Python and NumPy 2 for a separate decoder and analysis. A full rebuild also requires g++ with C++17. The packer requires a new destination. Compare the raw digest in ID order when using different compression libraries.

```sh
node tools/population.mjs --resolution 1024 --out out/population-1024
python -B validation/population.py generate --resolution 2048 --out out/population-reference
python -B validation/atlas.py --source out/population-1024 --source out/population-reference
node tools/atlas-pack.mjs --source out/population-1024 --out out/rebuilt.gz
```

Rise bounds use quarter periods, damping uses thousandths and voltage uses percent of static pull-in. Phase −1 selects all phases. The grid rows in CSV cover the whole matrix. Rise, voltage and damping rows refer to the selected cell. All bounds are inclusive.

