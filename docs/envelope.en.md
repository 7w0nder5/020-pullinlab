# 30 · Tighten position bounds with a speed limit and later readings

[Open the experiment](index.html?lang=en#envelopeLab) · [中文](envelope.md) · [Readings in motion](burst.en.md) · [Home](../README.en.md)

Select **Ramp 500**. In frame 65 the static interval misses the simulated endpoint of 476.704 nm. Allowing motion gives 457.6–481.2 nm from this pair alone. Including later measurements raises the lower bound to 463.8 nm. The width drops from 23.6 to 17.4 nm and the interval still contains the endpoint.

![Two readings, expansion and the forward and smoothed estimates](envelope.png)

## What follows from the readings?

One ppm is one millionth of the initial gap. With a 2 µm gap, 100 kHz natural frequency and 512 ticks per period, 500 ppm per tick corresponds to 1 nm per tick or 0.0512 m/s. Assume travel stays within 0 to 0.8 gap and speed never exceeds the cap. The circuit, calibration and allowance of ±1 code per reading follow sections 28 and 29.

- **Pair** uses two measurements. Each blue measurement bar shows the support of one reading. Expand the first support by the speed limit times the elapsed ticks. Intersect the expanded support with the last reading.
- **Forward** starts with the full stroke and expands and intersects at each measurement. AB alternates intervals of 30 and 2 ticks, BA uses 2 and 30. The initial position is not used. Future data cannot change the previous online result.
- **Smooth** repeats the procedure backwards from the final reading, intersecting the forward and backward sets. The last three bars estimate the same endpoint. The white line is a simulation check and never enters the inference. The first two bars show the earlier reading and its expansion.
- An empty set signals a conflict among the data, circuit and motion assumptions. The algorithm never resets the history automatically. A nonempty set still allows conservative slack and cannot establish the existence of a physical path. The reported peak speed samples integer ticks only, through the last complete pair.

Set the cap to **300**. Each of the 192 isolated pairs covers its endpoint. The forward history nevertheless becomes empty in frame 65. Smoothing finds no frame consistent with the entire record. Raise the cap to **400**. No forward conflict occurs, even though sampled speed reaches 408.30 ppm per tick. A limit that the readings fail to rule out still needs independent verification.

Select **Split interval**. Frame 8 alone gives 533.6–1266.8 nm and 1598.6–1600 nm. Total width is 734.6 nm, while the full span is 1066.4 nm. Smoothing leaves only 814–963.4 nm. Very narrow bands occupy at least two drawing units. Read exact endpoints from the card or CSV. Closed intervals sharing only one endpoint retain that point.

## Enclosing the charge during motion

Let t be time in ticks, T the pulse length, u the normalized travel and v the maximum normalized travel per tick. Partition endpoint positions into closed cells [a,b]. On a substep [t,t+Δ] the position must lie in [a−v(T−t), b+v(T−t)] clipped to [0,0.8]. Since c = 1/(1−u)+0.25 increases with u, this gives two constant bounds on capacitance.

Normalize q by the moving capacitor at rest times the probe bias. Each charge starts at zero and obeys dq/dt = (1−q/c)/4. Charge remains nonnegative. For a fixed q the right side increases with c. The two constant capacitances therefore bound every admissible path by scalar comparison. The exact constant-capacitance update is

~~~text
k = 1 − exp(−Δ/(4c))
q_next = (1−k) q + k c
~~~

Divide the lower charge by the upper endpoint capacitance plus 4, and vice versa for the upper bound. Calibrate each duration with its own voltage enclosure at zero. Round half up and allow ±1 code. Keep an entire cell if its code range is compatible with the observation. This covers every true position in the cell, including shared boundaries. Cell sizes are 25, 50, 100, 200, 400 and 800 ppm. Each tick can have 1, 2 or 4 substeps.

## Rounding and independent checks

The [kernel](../src/envelope.mjs) uses scale S = 2²⁵. The exponential argument magnitude lies in (0,0.2]. Alternating partial sums through orders 8 and 9 enclose 1−exp(−x), with each term rounded down and up. Choose the appropriate bound on k according to the sign of c−q to include discharge. The convex combination numerator is at most 5.25 S², below 2⁵³ even after adding S−1 for upward rounding. Final calibration and half-code comparisons use arbitrary-precision integers.

~~~sh
node tools/envelope.mjs --index 65
node tools/envelope.mjs --speed 300 --csv
node tools/envelope.mjs --case step --speed 16000 --cell 100 --substeps 4 --phase 2 --index 8 --shortError=-1 --longError 1
node validation/envelope.mjs
python -B validation/envelope.py
~~~

The CLI accepts the presets and offsets from 29. Project `PullInLab/25` stores speed, cell size and substeps under `envelope`. The frame number is shared with 29. The CSV writes one row per component and leaves endpoints blank for empty sets. Inference reads only the reported pairs and their order. The simulation endpoints are used for evaluation.

The [independent check](../validation/envelope.py) uses 45-digit decimal arithmetic for 96003 capacitance and exponential factors. Array operations recompute 348000 integer code bounds. A bitmap uses one bit per half of the smallest cell size to distinguish adjacent isolated points from a continuous interval. It clips only after dilation. Across 130 simulations, nine offset pairs and four numerical settings, the 378936 frame decisions produced 1136808 sets over the three passes. All endpoint sequences matched the bitmaps.

