# 29 · Does a static interval still contain a moving plate?

[Open the experiment](index.html?lang=en#burstLab) · [中文](burst.md) · [Moving capacitance](loading.en.md) · [Decoder](decoder.en.md) · [Home](../README.en.md)

Choose **Four-period ramp**. Frame 65 gives short code 988 at tick 2081 and long code 1197 at tick 2111. Send the pair to 28. The decoder accepts it and returns 15267–15277, equivalent to 465.912–466.217 nm. At the second sample the plate is at 476.704 nm, 10.487 nm above the upper bound.

![Frame 65, coverage by order and nine code offsets](burst.png)

## Separate two motion errors

| Reading | Short A | Long B |
| --- | ---: | ---: |
| Measured in motion | 988 | 1197 |
| Clamped at each pulse’s own endpoint | 988 | 1200 |
| Both clamped at the position at tick 2111 | 985 | 1200 |

For A the moving charge and the fixed charge give the same integer code. Travel after that reading changes the fixed code by three. B ends at the target time, yet motion during charging reduces its code by three. Both errors exceed the allowance of ±1. Of the nine possible offset pairs, five are accepted. All five intervals miss the final position.

## What changes with order?

A charges for one tick, B for 29 ticks. Each has one reset tick. With initial phase φ, frame j starts at φ+32j. AB samples at offsets 1 and 31. BA samples at 29 and 31. The short reading always goes to port A. Each order has a separate trajectory starting from rest because the charge windows also change the sense force. The probe area and bias come from 25. The remaining circuit and calibration follow 28.

| Default ramp, no added offset | Covered | Missed | Rejected | Largest miss |
| --- | ---: | ---: | ---: | ---: |
| Short then long | 146 | 44 | 2 | 10.487 nm |
| Long then short | 138 | 54 | 0 | 5.175 nm |

- Long first reduces the time between readings to two ticks. The worst miss shrinks while the miss count rises. Use the order cards to switch. A manually selected frame is preserved. Automatic selection finds the largest absolute miss for each order. If none exists, it selects the first rejection or the first frame.
- Grey marks denote rejections, with distance left undefined. Signed distance equals the final position minus the nearest point in the returned interval. Green ticks indicate zero distance. Choose **Return** to see frame 136, where the final position is 24.260 nm below the lower bound.
- Choose **Step**. In frame 0 the final position lies 1.629 nm above the upper bound. Shift A by 0 and B by +1. The reported codes are now 1024 and 1029, covering the position. Offsets affect digital readings across all frames and leave the trajectory unchanged. The nine cells carry no probability weights.
- Choose **Unpaired sample**. The short reading at tick 6144 is valid but lacks a long partner. A stop or the end of observation can interrupt charging. Counts include only complete pairs. Total supply work includes the unpaired sample and any unfinished charge. Negative travel lies outside calibration and leaves the common fixed codes blank.

## Reproduce and check

~~~sh
node tools/burst.mjs --case ramp --index 65
node tools/burst.mjs --case return --shortError=-1 --csv
node tools/burst.mjs --device examples/step.json --drive step --order BA --phase 31 --all --csv
node validation/burst.mjs --refine
python -B validation/burst.py
~~~

Presets are `ramp`, `reverse`, `step`, `rescue`, `return`, `partial` and `alone`. Both CSV files include both orders with the current one first. Add `--all` for nine rows per frame. Rejections keep their status with empty bounds and distance. Project `PullInLab/24` adds `burst` with order, phase, two offsets and frame number.

The [charge solver](../src/loading.mjs) uses the switches, forces and energy balance from 26. Reset clears only charge. Each pulse length has a separate zero calibration. An [independent voltage solver](../validation/burst.py) uses DOP853 with time in clock ticks. With z the probe voltage divided by its bias and c = 1/(1−u)+0.25, charging obeys c dz/dt = (1−z)/4 − z dc/dt. The coverage check reads the serial records from 28 directly.

Across 130 simulations, 21114 samples completed, including 62 unpaired readings. The 10526 complete pairs and nine offsets gave 94734 decisions, with 20940 rejections, 51733 covered positions and 22061 misses. At 1024, 2048 and 4096 steps per period all codes and decisions matched. At 2048 steps, maximum discrepancies were below 1.91 × 10⁻⁷ code before quantization and 4.21 × 10⁻¹¹ gap in travel. These counts describe the selected simulations and cannot estimate hardware reliability.

