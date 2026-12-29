# 31 · Can speed exceed the cap between two passing clock edges?

[Open the experiment](index.html?lang=en#tubeLab) · [中文](tube.md) · [Speed constraints](envelope.en.md) · [Home](../README.en.md)

Select **Between ticks**. Set the cap to 408.3034000 ppm per tick. With the short pulse first, the fastest of all 6145 integer samples is at most 408.303217. Between ticks 2082 and 2083 speed reaches at least 408.303536. The chosen threshold distinguishes the two checks. The difference is much smaller than a control step in 30.

![Zooming into a speed peak between two clock edges](tube.png)

## Read the intervals

One ppm is one millionth of the initial gap. Each speed interval below encloses the corresponding true maximum in ppm per tick. Time is measured from the left edge of the peak tick in units of 1/65536 tick.

| Order | Maximum at edges | Continuous maximum | Peak tick | Offset numerator |
| --- | --- | --- | ---: | --- |
| Short first | 408.303216–408.303217 | 408.303536–408.303537 | 2082 | 10921–10923 |
| Long first | 408.341977–408.341978 | 408.342849–408.342850 | 2094 | 42454–42455 |

- The graph subtracts the upper bound on the faster edge of the chosen tick. Each vertical unit is 10⁻¹² gap per tick. The white circle marks an inspection point. Lines connect midpoints for reading convenience. Toggle **Near peak** to see the full tick. Click the graph or use the arrow keys.
- Select **Boundary**. The cap of 408.3035365 lies within the peak bracket. An excess requires the lower bound to exceed the cap. An upper bound equal to the cap passes. A straddling interval alone cannot decide the comparison.
- Select **Largest gap**. The lower peak bound for tick 3368 exceeds the upper edge bound by 2630 vertical units. Its endpoints satisfy the cap, but some other edges in the run exceed it. Changing the tick retains the cap.
- The buttons cover ticks with a lower peak bound strictly above both endpoint upper bounds. There are 15 in AB and 11 in BA. This test certifies these examples and cannot rule out smaller differences elsewhere.

## Scope

The fixed conditions are a four-period linear ramp to 96% Vπ, damping ratio 0.025, phase zero, initial rest, 25% sense area and 20% Vπ probe bias. The circuit follows 29. The short and long pulses last 1 and 29 ticks, each followed by a reset tick. Editing other sections does not change these records.

Each run spans 6144 ticks. Travel stays within [0,0.288] gap and speed below 500 ppm per tick in both orders. This verifies the stroke and speed assumptions in 30 for these specific runs. Choose **Check 500 ppm in 30** to load the corresponding preset and frame. With zero added offset, static decoding accepts and misses 44 and 54 endpoints respectively among 192 pairs per order. The smoothed sets fully contain all 192 endpoint enclosures in each run.

## Enclose the continuous solution

The [interval solver](../validation/tube-kernel.mjs) uses ticks as time, Ω = π/256, and v the derivative of travel with respect to normalized time. Let D denote drive divided by Vπ, q denote probe charge divided by Cₛ₀Vπ, E = D/(1−u) and F = 4q/(5−u). During charging the equations are

~~~text
du/dt = Ω v
dv/dt = Ω [−u − 0.05 v + (4/27) (E² + F²/4)]
dq/dt = [0.2 − (1−u) F] / 4
~~~

Outside charging q is zero. Mechanical state remains continuous. Read the shared voltage at the end of each pulse before resetting. The ramp corner and switching events lie on tick boundaries, so each tick uses one smooth system.

1. Every endpoint is an integer multiple of 2⁻²⁴⁰. Arbitrary-precision integer operations round outward. An arctangent identity and alternating series bound π. Another alternating series bounds exp(−1/5) in the zero calibration.
2. For initial box Y and time interval I, inflate a box B until Y + [0,1] f(I,B) lies strictly inside B. Smoothness and this inclusion exclude departure from B during the tick. Denominators must remain positive. A failed enclosure stops certification.
3. Compute Taylor coefficients through degree 37, including division by the factorial. Evaluate the order-38 coefficient over the entire state box B and drive range to bound the Lagrange remainder. Interval Horner evaluation encloses the endpoint and entire tick. For the velocity derivative use one lower order and multiply the remainder coefficient by 38.
4. Where the velocity derivative keeps one sign, the largest absolute speed occurs at an endpoint. Bisect other intervals up to 16 levels. Point evaluations provide a lower bound on the maximum, interval evaluations an upper bound. Discard a branch only when its upper bound lies strictly below the other lower bound. Combine all 6144 local bounds to obtain the run maximum.

## Reproduce

~~~sh
node tools/tube.mjs --case missed
node tools/tube.mjs --case reverse --samples --csv
node tools/tube.mjs --order BA --index 2 --cap 2783140000
node tools/tube.mjs --csv
node validation/tube.mjs
node validation/tube-generate.mjs
~~~

Project `PullInLab/26` stores order, zero-based event index and integer cap under `tube`. One CLI `--cap` unit equals 10⁻⁷ ppm per tick. The tick CSV scales speed and displacement by 10¹² and raw codes by 10⁹. A row starting at t reports any reading at t+1. The detail CSV gives bounds at 129 equally spaced times within the selected tick.

The [regular audit](../validation/tube.mjs) checks source and archive hashes, recomputes the first 32 ticks and compares a floating-point simulation at 4096 steps per period. All 768 integer codes agree. The maximum distance from a floating-point raw code to its enclosure is below 1.18 × 10⁻⁸ code. The [full calculation](../validation/tube-generate.mjs) runs orders 38 and 42, checks interval overlap and integer codes, and compares the archive. The higher-order rerun checks implementation consistency. The enclosure argument rests on inclusion and the remainder. Only the ideal continuous model is covered. Manufacturing variations and measurement errors are outside its scope.

