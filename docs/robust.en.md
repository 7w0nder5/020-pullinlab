# Section 38 · Should the two material minima be combined?

[Workbench](index.html?lang=en#robustLab) · [中文](robust.md) · [Energy derivation](barrier.en.md) · [Refits](../validation/refit.json)

## Change the input by one millivolt

Select stretching, a length ceiling of 240 µm and a displacement bound of 67% of the initial gap. At 9957 mV all ten material pairs rule out reaching this displacement. Add 1 mV. The full fit still passes but only nine of the ten pairs pass. Select point 3 to inspect the margins after withholding the 240 µm specimens. Follow the link to section 18 to inspect their prediction error. The failed test leaves the motion unresolved.

At 50% the common limit drops to 9391 mV and point 1 sets the limit. Switch to bending with prestress alone and 60% at the same length. Points 1 and 5 tie at 9597 mV. Recheck the limiting pair whenever the settings change.

## Ten pairs and a constructed corner

For each model use the 12-term refits of section 18. Point 0 uses all data. Points 1 through 9 each omit one length group in steps of 10 µm from 220 to 300 µm. The omitted length is independent of the length ceiling being tested. Section 37 uses a different single-shape calibration.

Point 10 combines the lowest Young’s modulus from point 3 with the lowest prestress from point 1. This lower corner lies outside the convex hull in both models. The rectangle allows the two parameters to vary independently. The convex hull preserves the pairings in the refits. Neither set comes with a statistical coverage guarantee.

## Why the convex hull works

Retain the assumptions of section 37, including a flat stationary clamped beam, an ideal constant voltage step, nonincreasing energy and a continuous maximum displacement. For a fixed shape q on the normalized span, multiply the potential by the positive factor E/L⁴ to obtain

```
E/L⁴ [½ ∫(q″)² + γ/4 (∫(q′)²)²]
+ 6σ/(h² L²) ∫(q′)² − 6 ε₀ V²/(h³ g₀³) ∫q/(1−q).
```

L denotes length, h thickness and g₀ initial gap. Use the stretching coefficient γ of the selected model. For one cross section, model and displacement bound A, this expression is affine in E and σ. Suppose each pair proves positive potential for every shape with maximum A. Every convex combination then inherits positivity. Each proof can use its own coefficients. Do not interpolate voltage thresholds or mix models. Shortening the beam can only increase the elastic terms, so the result covers shorter lengths too. Monotonicity also permits testing the rectangle by its lower corner. The conclusion applies while a model solution exists and gives no hardware rating.

Take the minimum over pairs at one A before maximizing over 79 choices of A. With stretching at 240 µm and 67%, the full, paired and rectangle limits are 9978, 9957 and 9641 mV. After separately maximizing each curve across the 18 length and model combinations, the paired peaks exceed the rectangle peaks by 193 to 399 mV and fall below the full peaks by 15 to 93 mV.

## Reproduce offline

```sh
node tools/robust.mjs --case paired
node tools/robust.mjs --case next --csv --materials
node tools/robust.mjs --case tie --csv
node robust/audit.mjs
node --test tests/robust.test.mjs
python -B robust/fits.py
```

CSV gives 79 travel bounds. Add `--materials` for 11 sets of coefficients and exact margins at the chosen bound. Overrides include `--model stress|stretch`, `--lengthUm`, `--pct`, `--fit` and `--mv`. Regeneration uses NumPy and SciPy. The search respects the bending margin and stores coefficients in integer millionths. Python fractions and JavaScript big integers independently check 15,642 records at the limit and one millivolt higher, giving 31,284 boundary decisions. This checks the stored sufficient conditions. Optimality over all proof methods remains open.

