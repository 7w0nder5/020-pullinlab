# 09 · Travel after the first trip

[中文](cutoff.md) · [Open experiment](index.html?lang=en#cutoff) · [Threshold selection](design.en.md)

Choose **Load inertia example**. The step is 98% of the static pull-in voltage at damping ratio 0.005 and phase 3/32. The first trip occurs at 6.30859375 µs. At switch-off, 6.93359375 µs, the plate has traveled 69.37% of the gap and is moving forward at about 0.504 m/s. Continued drive reaches the stop at 7.25780 µs. Cutting power delays the stop to 7.69602 µs. Compare the same trace with zero and 1.25 µs delays.

## Clock alignment and free response

Each period has 16 clocks. The 32 phase offsets subdivide one clock interval, giving 512 ticks per period. A trip at sample k (zero based) and phase p causes a cut at tick 32k + p + D for integer delay D. The live trace uses the device, waveform and phase from section 04. Readout uses an added 25% of rest capacitance and a single pole at the natural frequency, with zero code error. Select the rule separately.

The driven model uses 1,024 steps per period. At the cut, voltage drops to zero. Position and velocity remain continuous. Let u₀ denote the initial travel fraction at the cut and v₀ its derivative with respect to dimensionless time.

```text
s = ω₀ (t − t_cut)
β = √(1 − ζ²)
u(s) = exp(−ζs) [u₀ cos(βs) + (v₀ + ζu₀) sin(βs)/β]
v(s) = exp(−ζs) [v₀ cos(βs) − (u₀ + ζv₀) sin(βs)/β]
```

Later positive maxima cannot grow. Check the initial state and the first positive maximum, or the endpoint if the observation ends sooner. Locate the first crossing of 0.8 by bisection on the rising branch. A stop terminates the path before any later commands. Otherwise the window ends at twelve periods. This model omits switch transients, stored charge and rebound.

## Holdout at threshold 1504, N = 1

At 100 kHz, all 4,512 sequences reaching the stop under continued drive trip before the stop. The last three columns partition that set. Of 5,408 other sequences, 256 experience a cut. The 32 phases of a trajectory are correlated.

|Ticks|Delay µs|Command too late|Stop after cut|Avoided|
|---:|---:|---:|---:|---:|
|0|0|0|219|4,293|
|8|0.15625|32|410|4,070|
|16|0.3125|154|577|3,781|
|24|0.46875|360|653|3,499|
|32|0.625|644|640|3,228|
|48|0.9375|1,239|653|2,620|
|64|1.25|1,852|705|1,955|
|96|1.875|3,058|345|1,109|
|128|2.5|3,646|181|685|
|256|5|4,341|31|140|

At 5 µs only 31 stops occur after a cut because 4,341 commands arrive too late. Read all three outcomes together.

## Reproduction

```sh
node tools/cutoff.mjs --rule 0 --delay 32 --example coastHit
node tools/cutoff.mjs --rule 0 --delay 32 --example coastHit --csv
node tools/cutoff.mjs --check --refine
python -B validation/cutoff.py
node validation/audit.mjs
```

Rule indices 0 through 3 map to 1504/N1, 1504/N4, 1536/N4 and 1696/N1. The CSV separates both paths, uses µs and dimensionless u and v, and leaves missing events blank. Output rounds to at most twelve decimal places. Computation keeps double precision.

The refinement run checks counts and first examples at 2,048 steps per period. The [independent solver](../validation/cutoff.py) uses SciPy DOP853 for motion and filtering, a matrix exponential for free motion and velocity roots to bracket events. The [audit](../validation/audit.mjs) compares the digest of all 396,800 classifications in case, rule, phase and delay order with the [reference](../validation/cutoff-reference.json).

