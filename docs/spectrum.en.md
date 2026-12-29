# 35 · Beam modes, split electrodes and softening near pull-in

[Open section 35](index.html?lang=en#spectrumLab) · [中文](spectrum.md) · [Static continuation](flex.en.md) · [Exercises 35A–35F](exercises.en.md)

Select **Mode 2 cancellation**. The solid trace crosses zero at the midpoint. The lobes move in opposite directions. The dashed orange trace gives the local contribution to the readout. The left integral is +1.007071 and the right is −1.007071. Joining the two electrodes cancels the linear capacitance response. Subtracting their readings gives 2.014143.

![Opposite half-electrode signals and the fundamental ratio against the voltage margin](spectrum.png)

1. Choose **Mode 1 addition**. At the same bias the two sides move together. Their sum is 2.369119. Drag the white divider to 53% or choose **Offset split**. The difference channel now picks up 0.339152 of the first mode. Move to 47% to check the sign.
2. Choose **Near pull-in**. The right plot always shows the fundamental. The remaining voltage margin shrinks from left to right. Select a point or use the slider to step through midpoint displacements. The log slope between the last two positive margins is 0.249984.
3. Select **At the fold**. The first frequency vanishes and falls outside the log plot. The other three stay positive. Use **Open fold in 17** to inspect the 12-term static solution for the same length and model.

## Normalization

Use the full nine-length material fits from [section 15](beam.en.md) with the normalized deflection q, fixed-voltage tangent T and load λ of section 17. The length coordinate s runs from 0 to 1. Uniform density cancels in the frequency ratio. Each beam uses its own zero-bias fundamental as the frequency unit. The lab does not infer Hz.

~~~text
M = ∫ ψψᵀ ds               T v = μ M v
φ = ψᵀv                     vᵀ M v = 1
fᵢ(V) / f₁(0) = √(μᵢ(V) / μ₁(0))
~~~

Section 17 measures stability in the bending energy norm. For frequencies, use the mass inner product and retain the variation of axial tension due to stretching. Odd perturbations have no incremental axial force at the symmetric equilibrium. Solve for the first two modes in each of two 12-term bases. A Cholesky factorization of T + M followed by Jacobi rotations of the transformed mass matrix gives 1/(1 + μ). At the fold the first frequency is set to zero after checking the eigenvalue residual.

Orient each mode so its value at s = 1/64 is positive. A unit change in modal coordinate adds φ to the normalized deflection. Normalize capacitance by the unbiased full-electrode capacitance. The split c changes the pickup only. The DC drive is uniform across the beam.

~~~text
h(s) = φ(s) / (1 − q(s))²
L = ∫₀ᶜ h ds                R = ∫ᶜ¹ h ds
d(L − R)/dc = 2h(c)
~~~

A centered split cancels the even-mode difference. The odd-mode sum vanishes for every split. The derivative uses fractions of length. Multiply by 0.01 for the local linear estimate of a one percentage point shift.

## The fourth root

Let u denote midpoint displacement divided by the gap. A star marks the static fold. The slider sets u/u★, so 99% refers to displacement. Let Q be the force vector from section 17 and z = da/du. At the fold λ′ = 0 and differentiation of the equilibrium equation gives Tz = 0. Differentiate again and multiply by zᵀ to get the first eigenvalue slope. Here δ denotes the relative voltage margin.

~~~text
μ₁′★ = λ″★ (zᵀQ)/(zᵀMz)
δ = 1 − V/V★
u★ − u ≈ 2 √(−λ★/λ″★) √δ
f₁(V)/f₁(0) ≈ A δ^(1/4)
A² = 2 √(−λ★ λ″★) (zᵀQ) / ((zᵀMz) μ₁(0))
~~~

Static derivatives give A = 1.956835 for the 240 µm beam with stretching. At zero bias the approximation gives 1.956835 where the ratio is exactly 1. At 99% of the critical midpoint displacement the estimate is 0.165330 and the solution is 0.163977, an overestimate of about 0.825%. The last positive margin is about 5.10 × 10⁻¹¹. Subtracting nearly equal voltages loses significant digits. The slope is blank unless two adjacent positive margins are available.

## Checks and reproduction

The [independent boundary value solver](../spectrum/reference.py) recomputes equilibrium at prescribed fractions of the section 17 collocation midpoint. A mesh of 24 cubic Hermite elements on the half beam supplies initial guesses for the continuous eigenfunction equations. An integral state enforces unit mean square over the full beam. At the midpoint even modes have zero first and third derivatives. Odd modes have zero value and second derivative. The differential equation eigenvalue equals 204.8 μ.

The [audit](../spectrum/audit.mjs) compares two models, nine lengths, 25 midpoint levels and four modes with the [compressed archive](../spectrum/reference.gz). The 1,800 modes give 59,400 half-beam samples. The table bounds the largest absolute differences and separates the neutral mode.

| Quantity | Maximum below |
|---|---:|
| Bias in V | 7.4 × 10⁻¹⁰ |
| Positive frequency ratio | 5.6 × 10⁻¹⁰ |
| Absolute differential equation eigenvalue of the neutral mode | 1.9 × 10⁻⁸ |
| Normalized mode shape | 3.6 × 10⁻⁸ |
| Sum or difference at the center split | 5.3 × 10⁻⁹ |

This undamped small-signal model omits fringe fields, nonuniform mass and readout loading. Material inputs come from static data. Agreement between solvers cannot establish the error of a physical resonance prediction.

~~~sh
node tools/spectrum.mjs --case odd
node tools/spectrum.mjs --mode 1 --level 99999 --splitPct 53
node tools/spectrum.mjs --model stress --lengthUm 300 --csv
node tools/spectrum.mjs --case fourth --shape --csv
node --test tests/spectrum.test.mjs
node spectrum/audit.mjs
python -B spectrum/reference.py
~~~

`--level` uses parts per 100000 of the critical midpoint displacement. Valid settings are multiples of 5000 from 0 to 95000, then 99000, 99900, 99990, 99999 and 100000. The spectrum CSV covers 100 rows. The shape CSV samples 129 positions for the selected mode. The last command needs NumPy and SciPy and recomputes the archive for comparison.
