# 25 · Two travel intervals for code 1109

[Open charge sharing](index.html?lang=en#meterLab) · [中文](meter.md) · [Exercises](exercises.en.md) · [Home](../README.en.md)

Select **Two intervals**. Move from 0.300 to 0.669 travel. Both positions give 1109, even though they are 738 nm apart for a 2 µm gap. **Lock** the code and shorten charging until the second interval disappears. The white dot follows the physical setting. Orange dots mark the midpoints of the intervals associated with the query.

![Transfer curve with two inverse intervals and the energy account](meter.png)

## Measuring at a fixed position

Section 01 supplies the drive area, gap, spring stiffness and natural frequency. A separate sense electrode on the same side has a specified fraction of the drive area. Normalize capacitances by its zero-travel value Cₛ₀. At u = x/g, the sense capacitor and fixed stray total Cₛ₀ c, with c = 1/(1−u) + p. The hold capacitor is Cₛ₀ h. Both p and h refer to this branch alone.

1. Leave the hold capacitor disconnected. Charge the empty sense branch from a constant source B through resistance R for m ticks of Δt = T₀/512. Write R Cₛ₀ = r Δt and a = m/r. The final voltage is V₁ = B (1−exp(−a/c)).
2. Disconnect the source and attach the empty hold capacitor. The charge Q = Cₛ₀ c V₁ now gives V₂ = Q/[Cₛ₀ (c+h)]. Sample, then discharge both capacitors. Each reading starts with zero charge.
3. Let F(c) = V₂/B. The continuous response is y = 1024 F(c)/F(1+p). Round down y + 0.5 and clip to 0–8191. Recalibration at zero travel after every change makes the static code independent of bias. Changing frequency also changes R because the RC scale is held fixed in ticks.

The source provides BQ. Losses are BQ − QV₁/2 during charging, Q(V₁−V₂)/2 during sharing and QV₂/2 on reset. The default total is about 13.851 fJ. This model clamps the plate and treats sharing and reset as instantaneous. It excludes switch injection, inductance, leakage, noise and mechanical loading by the probe.

## Finding every interval

Increasing c raises the share of voltage that reaches the hold capacitor and slows charging. With z = a/c, the sign of F′(c) is the sign of h(exp(z)−1−z) − a. This expression decreases with travel. There is at most one interior peak. Check both endpoints, bisect to find any peak, then invert half-integer thresholds on each monotone branch. Join the intervals that meet at the peak.

The default code 1109 corresponds to [0.297863, 0.301880) and (0.667901, 0.669749], rounded for display. The descending branch reverses the endpoint convention. The top code 1143 has a single interval. Its center is unreachable because the peak is 1142.815. With **One top bin**, the curve still turns but the peak and endpoint both round to 1887.

The slider uses a 0.001 grid. Inversion is continuous. If an interval contains no slider tick it remains visible with its jump button disabled. Interval CSV stores endpoints to ten decimal places with two separate inclusion flags.

## Reproduce the checks

```sh
node tools/meter.mjs --code 1109
node tools/meter.mjs --trackTicks 31 --positionMilli 800
node tools/meter.mjs --device examples/step.json --csv
node tools/meter.mjs --bins --csv
node validation/meter.mjs
python -B validation/meter.py
```

The first two commands print the circuit values, energy and inverse results. Stroke CSV has 801 rows. Interval CSV contains one row per connected interval of a reachable code. Project format `PullInLab/20` adds `meter`. A null `code` follows travel. Older projects load the default circuit.

The [independent calculation](../validation/meter.py) uses the remaining gap, finds derivative zeros with SciPy and traverses half-integer crossings in physical order. The 31 charge durations, six RC scales, seven hold ratios and three stray settings yield 3,906 curves. Of these, 1,405 fall, 713 rise and 1,788 have an interior peak. Of the last group, 1,684 have codes with two intervals. Counting each circuit separately gives 2,106,646 reachable codes including 84,153 with two intervals.

The [offline audit](../validation/meter.mjs) checks the peaks, 3,128,706 slider readings and 2,186,893 boundaries. The digest records the lower adjacent code, direction and crossing rounded to one millionth of the initial gap. Additional checks cover adjacency, endpoint ownership, interior samples and unrounded boundary residuals. Both methods assume the same ideal circuit. Agreement does not establish physical sensor accuracy.
