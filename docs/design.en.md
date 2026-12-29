# Choosing a threshold against a deadline

[中文](design.md) · [Experiment 07](index.html?lang=en#design) · [Independent results](../validation/design-reference.json) · [Programmable RTL](../rtl/threshold_trip.sv)

## Separate the traces before choosing a rule

All runs start with a 2 µm gap, 10,000 µm² plate, 1 N/m spring and 100 kHz resonance. Bias runs from 80% to 110% of static pull-in voltage in one percentage point increments. Compare a step with a four-period ramp. Integration ends at 80% travel or after twelve periods.

| Cohort | Damping ratios | Mechanical traces | Stop sequences | No-stop sequences |
| --- | --- | ---: | ---: | ---: |
| Tuning | 0, 0.010, 0.025, 0.050, 0.100, 0.200 | 372 | 5,440 | 6,464 |
| Holdout | 0.005, 0.017, 0.037, 0.075, 0.150 | 310 | 4,512 | 5,408 |

Each trace contributes 32 correlated offsets, all in the same cohort. Counts in this table are per front end. There are four front ends. The withheld damping levels fall between the tuning levels. The result tests interpolation in damping with other device settings held fixed. Generalization to new devices and noise conditions remains untested.

For each front end, thresholds range from 1152 to 2176 in increments of 32 codes. Trip persistence N runs from 1 to 16 samples. A trip exactly at the required lead time is on time. A later trip before the stop is late. A stop without a trip is a miss. A trip without a stop during observation is a false alarm. There are 87,296 sequences and 46,092,288 rule evaluations. Each is scored against five warning deadlines.

## How to read the map

1. Selection uses only the tuning set. The cap compares the false count times 100 against the percentage limit times the number of no-stop sequences. Rounding displayed percentages cannot change eligibility.
2. Choose the rule with the most timely detections under the cap. Break ties by fewer false alarms, fewer misses, smaller N, then lower threshold.
3. Apply this frozen rule to the holdout. Orange hatching marks settings above the tuning cap, the white dot marks the automatic choice and an outline shows the setting under inspection.
4. The denominator for timely detections is every stop sequence. The denominator for false alarms is every no-stop sequence. Repeatedly adjusting a setting after viewing the holdout is exploratory analysis.

## Two reproducible findings

**Late trips matter.** Choose both effects, a 5% false-alarm cap and 0.625 µs of warning. The tuning set selects threshold 1504 and N = 1. All 4,512 holdout stop sequences trip, yet 644 are late and only 3,868 are on time. There are 256 false alarms among 5,408 no-stop sequences. Set the sliders to 1536 and N = 4 on the same front end to see 680 timely detections, 483 late trips, 3,349 misses and 160 false alarms.

**Zero training errors of one type do not guarantee zero errors on new traces.** Choose **Replay zero-cap exception** to load a step at 92% bias and damping ratio 0.005, offset zero. The zero cap selects 1696 and N = 1. Clock 16 trips at 9.375 µs but the plate avoids the stop for the entire window. All 32 offsets of this one trace trigger false alarms, accounting for the entire holdout false count. Section 04 retains its threshold of 1536. Section 07 applies its own front end, threshold and N to the device, waveform and phase from 04.

## Two ways to compute the table

The [JavaScript sweep](../src/design.mjs) finds the minimum code over every N-sample window ending at the current clock. That minimum is the highest threshold supported by the window. Recording newly crossed thresholds in chronological order writes each first-trip cell at most once. The [Python check](../validation/design.py) solves mechanics and filtering in physical units, truncates the signal at each deadline, then accumulates histograms of the maximum window minimum at each offset.

Section 07 integrates 1,024 steps per period, sampling 512 interleaved points per period as before. At the earlier 512-step resolution, one held-out code differed from independent integration. At 98% bias, damping 0.005, step drive and ideal sensing, the zero-phase reading at 6.875 µs changed from 3194 to 3195. Both 1,024 and 2,048 steps agree on 3195. This code exceeds all thresholds tested and the counts were unchanged. Sections 01–06 retain the original 512-step baseline.

```sh
node tools/design.mjs --check
node tools/design.mjs --csv 3 0.625 5
python -B validation/design.py
node validation/audit.mjs
python -B validation/threshold.py
python -B validation/rules.py --netlist out/threshold-validation/threshold_netlist.v
```

The [hardware replay](../validation/rules.json) drives the programmable alarm with the combined-front holdout samples for 1504 / N 1 and 1696 / N 1. Each rule covers 9,920 frames. Together they provide 2,413,098 valid inputs. Including arm and reset, RTL and generic netlist each ran 2,432,939 clocks with zero mismatches. Hardware sees quantized input codes. Software classifies stop and warning times on the same time axis.

The CSV arguments are profile index, warning time in µs and cap in percent. Profiles 0 through 3 denote ideal sensing, added capacitance, filtering and both effects. Each setting has a tuning row and a holdout row. The `selected` flag follows the automatic rule even when a different cell is being examined. Independent integration requires NumPy and SciPy. The archive audit checks per-trace code digests and study contents without those packages.
