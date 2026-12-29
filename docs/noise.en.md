# Time correlation and the first trip

[中文](noise.md) · [Experiment 08](index.html?lang=en#noise) · [Archive](../validation/noise.json) · [Source](../src/noise.mjs)

## A two-clock example

Suppose both nominal samples are one code below threshold. The possible errors are −1, 0 and 1, with equal probability. Each clock crosses with probability 1/3. When one high suffices, two independent draws give a 5/9 chance of tripping. Keeping a single offset for both clocks gives 1/3. When both clocks must be high, independent draws give 1/9 while a fixed offset still gives 1/3. The persistence rule reverses the effect of correlation.

In [08](index.html?lang=en#noise), choose a rule and select **Load largest contrast for this rule**. This loads the associated device, drive, sampling phase and front end into 04 and sets the amplitude in 08. Neither of the following traces reaches the stop, so the percentages measure false trips.

| Threshold / N | Input | Fresh | Keep 7/8 | Fixed |
| --- | --- | ---: | ---: | ---: |
| 1504 / 1 | 99% bias, ζ = 0.075, ramp, 22/32 | 98.55% | 57.31% | 35.66% |
| 1536 / 4 | 92% bias, ζ = 0.037, step, 6/32 | 6.75% | 35.03% | 40.31% |

Each uses the same ±64 code range. These are extremes identified after inspecting the results. For each rule, five amplitudes and 9,920 holdout sequences were searched for the largest absolute difference between fresh and fixed offsets. The metric is timely warning for a stop and false alarm otherwise. The holdout table gives aggregate rates.

## Probability model

Use 1,024 integration steps per period as in 07. Parasitic capacitance is 25% of the resting value and the cutoff is the resonance frequency. Integer error is added after quantization. At the first valid clock draw a uniform offset from −A through A. On every subsequent clock keep the previous offset with probability ρ, otherwise independently draw from the same distribution. A redraw can produce the old value. The modes use ρ = 0, 7/8 and 1. Amplitudes are 0, 1, 8, 32 and 64 codes. For the positive thresholds in this study, clipping to 0–8191 after addition preserves the comparator output.

Track untriggered probability mass `p(e,k)` at offset e and previous high streak k. Increment k on a high, otherwise set it to zero. Any mass reaching N contributes to the first-trip probability for this clock and leaves the process. For the remaining mass q, the next state is

```text
p_next(e,k) = ρ q(e,k) + (1−ρ) Σ_d q(d,k) / (2A+1)
```

The implementation partitions offsets at every observed comparator boundary. All offsets in an interval give identical high/low decisions at every clock. A redraw enters an interval with probability equal to its integer count divided by 2A + 1. This reduces the state space while preserving the distribution. Computations use floating-point arithmetic. Total first-trip mass plus terminal silence is one.

Offset +A at every sample gives the earliest possible trip. If −A at every sample also trips, its time is an upper bound on the first trip for every admissible error path. Increasing a sample cannot break an existing high run. This bound applies only to the specified amplitude, input and rule.

## Reproduction and limits

```sh
node tools/noise.mjs --check
node tools/noise.mjs --example 0
node tools/noise.mjs --example 2 --csv
node --test tests/noise.test.mjs
python -B validation/noise.py
```

Examples 0–3 map to 1504/1, 1504/4, 1536/4 and 1696/1. The JSON example describes the device, clock and front end for 04. The rule and amplitude in 08 come from the example number. Save a project to preserve both. The CSV uses zero-based clocks. The display counts from one. Each row contains the probability of a first trip at that clock, cumulative probability through that clock and the probability of no trip in the frame.

The [independent probability check](../validation/noise-reference.json) uses the same 1,206,549 raw codes but tracks every individual integer error in NumPy. The largest absolute discrepancy was below 8 × 10⁻¹² across the 60 summary rows and below 7 × 10⁻¹⁶ across the four examples. The [section 07 check](design.en.md) covers the underlying mechanical and analog calculations.

Aggregate statistics sum the conditional probabilities of individual sequences. Timely detection, late detection and misses use 4,512 stop sequences. False alarms use 5,408 no-stop sequences. Minimum lead is 0.625 µs. Expected counts can be fractional. Different phases of a trace are correlated. Independence concerns the fresh error draws. No measured noise data were used. Timing jitter, overload recovery and mechanical noise are outside this experiment.
