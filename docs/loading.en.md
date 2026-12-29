# 26 · The probe pulls on the moving plate

[Open probe loading](index.html?lang=en#loadingLab) · [中文](loading.md) · [Fixed-position circuit](meter.en.md) · [Home](../README.en.md)

Select **Probe-induced**. A 92% Vπ drive step takes the unprobed plate to 42.597% travel before it turns back. Connect a sense electrode with 50% area, 40% Vπ bias, a 16-tick track window and a two-tick RCₛ₀. The plate reaches the stop at 11.2231 µs. Use **Full time axis** to inspect the rest of the unprobed trajectory.

![Two trajectories, 18 completed samples and the energy at the stop](loading.png)

## Inspect the last sample

By default the white cursor marks the earliest sample of largest absolute code error. Here sample 17 finishes on tick 560. Travel increases from 0.659592 to 0.716715 while charging. The reading is 1771. Starting with the plate clamped at the final position instead gives 1841. Select **Invert moving code in 25** to locate 1771 on the static curve. The slider shows the final position rounded to 0.001, with the query locked. Neither the query nor the static travel setting drives the dynamics.

The two comparisons serve different purposes. The trajectory change shows the effect of the additional force. Code error compares a moving and a fixed capacitor at the same end position. Select **Return** and inspect sample 13. Its error is +1.

## Switching and motion

Let s = ω₀t, u = x/g and v = du/ds. Use α for sense area ratio, p for stray capacitance ratio, b for sense bias divided by Vπ, h for hold ratio and q = Q/(Cₛ₀ Vπ). Displacement, velocity and charge start at zero. The normalized drive D(s) follows the waveform in 04. Section 25 supplies the sense circuit. Write c = 1/(1−u)+p and τ = 2πr/512, with r the number of RCₛ₀ ticks.

```text
du/ds = v
dv/ds = −u − 2ζv + (4/27) [(D/(1−u))² + α (q/(1+p(1−u)))²]
dq/ds = (b−q/c)/τ
```

Use the third equation during charging. Otherwise q is zero. The two electrodes act on the same side, share displacement and have separate areas. Fixed stray capacitance stores charge without contributing force. The control removes the entire sensing branch and keeps the same drive.

- The first tick φ ranges from 0 to 31. Window j begins at φ+32j and lasts m ticks. There is no charging before time zero.
- At the end of each window, read the normalized shared voltage q/(c+h) using the zero-travel calibration from 25. Immediately empty both capacitors without changing mechanical state. The readings export retains the pre-share and held voltages. The energy export shows the post-reset state on the same edge.
- Stop at u = 0.8 or after 12 periods. A complete reading at the horizon is valid. First contact takes priority over a simultaneous sample. An interrupted charge retains field energy without producing a sample. **Partial charge** has 191 completed readings.
- On rebound beyond zero, the capacitance law extends to u < 0. The static query covers [0, 0.8] and is available only within that stroke.

Why does error reverse sign on return? If travel increases throughout the window, capacitance never exceeds its final value. At equal positive charge the moving node has equal or higher q/c and draws equal or lower current. From a shared zero initial charge it cannot end above the fixed-position reference charge. The denominator c+h is common and rounding preserves order. For monotone return the inequality reverses. The endpoints alone cannot determine the sign if the plate turns within the window.

## Energy and reproduction

The energy scale is k g², with k the stiffness and g the gap. Normalized stored energy is (4/27)αq²/c. Count mechanical work from the drive and energy supplied by the probe source as inputs. They balance mechanical energy, stored sense energy, viscous loss, series resistance, sharing loss and reset loss. Probe work is an internal transfer included once in the mechanical account. Select **Probe alone**. With zero drive, 16 readings complete before the stop and about 2.4659 pJ remains in the electric field.

```sh
node tools/loading.mjs --case induced
node tools/loading.mjs --case probe --csv --energy
node tools/loading.mjs --case rebound --reading 13 --csv
node tools/loading.mjs --device examples/step.json --drive ramp --phase 31
node validation/loading.mjs --refine
python -B validation/loading.py
```

Project format `PullInLab/21` adds `loading.phase` and `loading.reading`. A null reading follows the largest absolute error. Older projects start at tick zero. Pass a complete section 25 settings file to `--meter`. Presets are `induced`, `probe`, `rebound`, `partial`, `slow` and `step`. The energy CSV includes fractional stop ticks. The sample CSV includes only complete readings.

The [browser solver](../src/loading.mjs) integrates charge at 2,048 steps per period with further refinement inside short RC windows. The [independent solution](../validation/loading.py) uses SI quantities and terminal voltage, including the V dC/dt current, with piecewise SciPy DOP853 integration. Ten drives cross ten circuits, with all phases checked for two of those pairs. Of 162 matched experiments, 31 stayed clear in both runs, 40 stopped in both, and 91 stopped only with sensing. In 82 probed runs the last charge was incomplete.

At 1,024, 2,048 and 4,096 base steps per period, all 11,579 dynamic readings and their static references match the independent codes. In 4,623 cases the dynamic code differs from its static reference. At 2,048 steps the largest stop time difference is below 1.15×10⁻⁹ periods and the maximum energy residual below 2.12×10⁻⁸ k g². The cases test the model and cannot estimate field failure rates. The simulation omits fringing, electrode mass changes and switch parasitics.
