# Switch deadlines and passive discharge

[Open section 22](index.html?lang=en#recovery) · [中文](recovery.md) · [Drive circuit](supply.en.md) · [Exercises](exercises.en.md)

## Why does phase 17 trip 31 ticks after phase 18?

Choose **8-tick source** and keep the threshold at 1504 with N = 1. A tick lasts 19.53125 ns. Each phase reads once every 32 ticks. Phase 17 sees 1503 at tick 305 and has to wait until tick 337. Phase 18 sees 1507 at tick 306, the first code that meets the threshold.

| Phase | Trip tick | Last clear switch | Contiguous delays starting at zero |
| ---: | ---: | ---: | ---: |
| 0 | 320 | 362 | 0–42 |
| 17 | 337 | 362 | 0–25 |
| 18 | 306 | 362 | 0–56 |

Choose **Shared limit**, then **Tightest 17**. Use the right arrow on the delay slider to advance one tick. A switch at tick 363 leads to a stop near tick 415.145. Try **4-tick source** to see how a different charging rate shifts the trip. At a delay of 32 ticks, 25 phases switch and stay clear with the eight-tick source, compared with 9 for the four-tick source.

## Reading the map

- Each row represents a sampling offset and each column a delay. Zoom covers 128 consecutive delays. **Show all** displays 0–511. The offset selector and delay slider allow exact selection. The list below gives every inclusive interval for the selected phase.
- The lab integrates the sustained trajectory first and tries every switch time on its grid. The interpolated stop is never sampled. For each of four rules and each of 32 phases, it finds the first trip and adds every integer delay. Phase affects the command but leaves the trajectory unchanged until the switch.
- A completed switch either stays clear through the window or leads to a stop. A prior stop, a pending command and a missing trip all leave the source connected. A trajectory without a trip can also remain clear under sustained drive.
- Starting at zero, the first unsuccessful delay ends the contiguous clear range. A later return to clear cannot extend this limit. The minimum over 32 phases defines the shared limit. If any phase fails at zero, the panel shows **None**. The count for a specific delay is computed separately.
- **Slow charge** uses threshold 1696 and N = 1. Phase 30 trips at tick 5854. Delay 290 places the switch exactly at tick 6144. Another tick places it beyond the 12-cycle window. Replay in section 21 is enabled only for its supported delay settings. The page never rounds the delay to a preset.

## When can integration end early?

Use the [section 21 normalization](supply.en.md). Time is ω₀t, travel u is measured in initial gaps g, and v is its derivative in normalized time. The stop is at a = 0.8, p is shunt capacitance divided by C₀, and q is terminal charge divided by C₀Vπ. Energies are in units of k g². Subtract the present energy from the energy of a stationary plate at the stop with the same charge. Call this difference M.

$$
 f(x)=\frac{1-x}{1+p(1-x)}, \qquad
 M=\frac{a^2-u^2-v^2}{2}+\frac{4}{27}q^2[f(a)-f(u)] .
$$

$$
 M'=2\zeta v^2+\frac{8}{27}q\,q'[f(a)-f(u)]\ge 0.
$$

With only the drain resistor connected, q ≥ 0 and q′ ≤ 0. Before the stop u < a, and f decreases, so both terms in the derivative are nonnegative. Reaching the stop would require M = −v²/2 ≤ 0. Once M is positive, the plate cannot reach the stop under continued passive discharge. A nonpositive initial value leaves the outcome open. Switches at ticks 362 and 363 both have negative initial margins and end differently.

The [solver](../src/recovery.mjs) factors differences to reduce cancellation. It exits when M exceeds 10⁻⁷ at the switch or during discharge. For unresolved states it integrates log charge, checks for peaks within steps and locates the first stop. The numerical guard supplies no rigorous floating-point error bound. A `window` entry only establishes clearance through the end of the observation window. Reconnection, active loads and charge injection are outside this argument.

## Reproduction and exports

~~~sh
node tools/recovery.mjs --case safe
node tools/recovery.mjs --case safe --cuts
node tools/recovery.mjs --case slow --policies
node --test tests/recovery.test.mjs
node validation/recovery.mjs --refine
python -B validation/recovery.py
~~~

The first three commands also accept `--config FILE` in place of `--case NAME`. Use the same `config`, `drive` and `supply` objects as in 21. The sweep uses their device, waveform, source, drain and shunt settings. Projects in `PullInLab/17` store the selected rule index, phase and delay separately in `recovery`. Older projects default to rule 0, phase 0 and delay 32.

- `--cuts` gives the state at each switch and the decision method. The last column is the absolute decision time in microseconds. For early exits it marks the first observed crossing of the numerical guard.
- `--policies` exports inclusive delay intervals for all 128 rule and phase pairs. Missing trips and absent limits are blank in CSV. JSON uses null for a missing trip and −1 for an absent limit.
- The [independent C++ solver](../validation/recovery.cpp) integrates terminal voltage and exits early when total energy drops below the spring energy required to reach the stop. Python and a local g++ reproduce both refinements. The default numerical audit uses Node.js to unpack the [reference records](../validation/recovery.gz) and compare the [manifest and digests](../validation/recovery.json). The browser solves the selected circuit locally.
- Nine combinations of voltage, damping and rise time, three shunts and eight source values give 216 drive trajectories. Each has eight drain settings. Two JavaScript and two C++ resolutions agree on 707,392 ADC codes, 5,659,136 switch outcomes and 113,246,208 action classifications. Actions reuse physical trajectories. At baseline JavaScript resolution 248 switches rely on the finite window alone. A shared limit exists for 3,590 circuit and rule pairs. These results apply only to this discrete study and model.
