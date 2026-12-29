# 27 · Can a second pulse resolve an ambiguous reading?

[Open the two-read lab](index.html?lang=en#dualLab) · [中文](dual.md) · [Charge sharing](meter.en.md) · [Home](../README.en.md)

Clamp the plate at 30% of the initial gap and choose **One × 8**. Code 1109 admits two intervals, spanning about 743.77 nm. Select **Add 2**. The second reading is 993. The intersection now has one interval spanning 5.1895 nm. With **Allow ±1**, the same readings give a span of 24.1092 nm.

![Energy, worst span and the joint travel interval](dual.png)

## Read the plot

- The horizontal axis shows maximum source energy across the stroke in fJ. The logarithmic vertical axis shows the greatest span over all observations in nm. Squares represent single readings, dots represent pairs and a white ring marks the selection. The line joins schedules where improving one cost requires increasing the other.
- Select **Best pair**, then **Worst observation**. At 32 ticks and ±1 code in the default circuit, one worst observation for pulses of 1 and 29 ticks is 1023 and 1026. Its span is 9.79204 nm. The best single uses 31 ticks and spans 31.6170 nm. Both schedules include reset time.
- **Single wins** changes the hold capacitor to 8 Cₛ₀ and stray to 100%. The best single now spans 16.1852 nm and the best pair 16.5804 nm. Edit the circuit in section 25 to compare other settings.
- If the selected schedule no longer fits a reduced budget, the lab chooses the least-span schedule that fits. Offsets A and B move independently in whole codes. Presets restore the circuit in 25 and retain the geometry from 01. Each pulse has its own zero-travel calibration.

## Bounds over continuous travel

The plate stays fixed and the circuit follows section 25. Each pulse starts empty, charges for m ticks and shares charge before a one-tick reset. A single costs m+1 ticks and a pair costs m+n+2. Reversal changes neither intersection nor energy, so keep m ≤ n. The 32-tick budget admits 31 single and 225 paired schedules, including 15 equal-duration pairs.

Let fᵢ(u) be the ideal integer code for reading i and zᵢ the observed code. Each error may be any integer from −e to e, with e equal to 0, 1 or 2. For a fixed observation z find all u satisfying |fᵢ(u)−zᵢ| ≤ e for every reading. For each allowed band invert its contiguous code range on the monotone branches from 25. Intersect the resulting sets across readings. Half-integer thresholds belong to the higher code. The span includes the gap between disjoint intervals. Open boundaries contribute their infimum and supremum.

For a single point estimate under absolute error, the smallest worst error is half the span. The midpoint of the outer endpoints attains it. Any other point is further from at least one end. This midpoint can lie in a gap between feasible intervals. It need not represent a physical solution. The slider chooses an example position and does not set inversion resolution.

Two positions u and v can give the same observation exactly when |fᵢ(u)−fᵢ(v)| ≤ 2e for every reading. This is the intersection condition for two integer intervals of radius e centered on the true codes. The [browser algorithm](../src/dual.mjs) uses that condition.

1. Merge the half-integer crossings from both pulses to obtain constant-code regions. Retain boundary ownership.
2. Treat each region as a source of left endpoints. Expand each of its true codes by ±2e, invert the bands and find the furthest compatible right endpoint of their intersection.
3. Take the maximum span. Enumerate offsets within ±e of the winning left codes and find a common observation giving these outer endpoints. Repeating a pulse cannot improve worst span because both errors may agree.

A pulse draws Cₛ₀ B² c [1−exp(−m/(r c))], where c = 1/(1−u)+p, B is the sense bias and r the RCₛ₀ time in ticks. Write z = m/(r c) > 0. The sign of the derivative with respect to c is the sign of 1−(1+z)exp(−z), which is positive. Thus the maximum occurs at u = 0.8. Sum both terms for a pair. This excludes conversion and switch control costs. If the plate moves between pulses, see [the dynamic experiment](loading.en.md) for the limitations of static inversion.

## Reproduction

```sh
node tools/dual.mjs --firstTicks 1 --secondTicks 29 --focus worst
node tools/dual.mjs --firstTicks 8 --secondTicks 0 --tolerance 0
node tools/dual.mjs --tolerance 2 --firstOffset -2 --secondOffset 2
node tools/dual.mjs --csv
node validation/dual.mjs
python -B validation/dual.py
```

Project format `PullInLab/22` adds `dual` for the pulse lengths, error bound, budget, offsets and display mode. Travel uses `positionMilli` in 25. The CLI accepts complete circuit and device settings via `--meter` and `--device`. A zero second duration means a single reading. CSV sorts by span, energy, then ID. The last column marks the Pareto frontier.

The [independent C++17 implementation](../validation/dual.cpp) recomputes crossings from remaining gap and voltage in long double precision. It enumerates every allowed observation in each region and records the first and last compatible positions by observation. Six RC scales, seven hold ratios and three stray levels give 126 circuits. With 256 schedules and three error bounds, that gives 96,768 comparisons. Across 30,435,262 constant-code regions the enumeration visits 1,008,273,396 observations. Counting distinct observations separately within each design and error setting gives 266,313,935. The largest span difference between implementations is under 6×10⁻¹⁴ g.

| Allowed offset | Best pair smaller | Tie | Best single smaller |
| --- | ---: | ---: | ---: |
| 0 | 115 | 0 | 11 |
| ±1 | 110 | 5 | 11 |
| ±2 | 102 | 12 | 12 |

Each row counts 126 equally weighted circuits at 32 ticks. Differences within 10⁻¹² of the gap count as ties. The comparison uses no probability model or assumption of independent, identically distributed errors.
