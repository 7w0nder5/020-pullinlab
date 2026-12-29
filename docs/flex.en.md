# 17 · One voltage, two beam shapes

[Open section 17](index.html?lang=en#flex) · [中文](flex.md) · [Measured inputs and the single shape](beam.en.md)

Choose **With stretching**, **240 µm**, **6 terms** and **After**. At a midpoint displacement of 54% of the gap, the equilibrium voltage is 10.828800 V. Solving on the other side of the peak gives a second equilibrium at 42.840% of the gap. A small perturbation distinguishes the two shapes.

![The white ring and violet dashed shape mark a second equilibrium at the selected voltage](flex.en.png)

- Select a point on the voltage curve or move the slider. The solid white dot follows the cursor. A white ring shows a second solution if it lies within 0–65% of the gap.
- Select **At fold** for the computed maximum. Arrow keys move from this point to the adjacent integer percentages. The lowest symmetric incremental stiffness vanishes at the peak.
- Change **1 term** to **12 terms**. E and σ remain fixed at the values fitted to all nine lengths. This isolates the effect of the assumed shape. Section 15 separately reports predictions with one length held out.

## Governing equation

Normalize position by length L and deflection by gap g. Assume a uniform rectangular beam of thickness h, full electrode coverage and initial tensile stress σ. Neglect fringing. Integrate over [0,1]. Setting δ to zero removes stretching while retaining initial tension.

~~~text
s = x/L                    q(s) = w(x)/g
q'''' − p q'' = k/(1−q)²
p = p₀ + δ ∫ q′² ds        p₀ = 12σL²/(Eh²)
δ = 6(g/h)²                 k = 6ε₀V²L⁴/(Eh³g³)
q(0) = q′(0) = q(1) = q′(1) = 0
~~~

## Displacement continuation

The [page solver](../src/flex.mjs) integrates shifted Legendre polynomials twice. Orthogonality to constants and linear functions for degrees two and above enforces both clamped boundaries. Each basis function has squared curvature integral H. The first reproduces the assumed shape from section 15. Even degrees represent symmetric equilibria. Odd degrees provide a separate check on antisymmetric disturbances. Use 40 Gaussian nodes on the half beam.

~~~text
H = 1024/5                 Jᵢⱼ = ∫ ψᵢ′ ψⱼ′ ds
q = ψᵀa                    c = ψ(1/2)
v = Ja                     Q = ∫ ψ/(1−q)² ds
λ = k/H                    R = a + (p/H)v − λQ
T = I + (p/H)J + (2δ/H)vvᵀ − 2λ ∫ ψψᵀ/(1−q)³ ds

[ T  −Q ] [ da/du ]   [ 0 ]
[ cᵀ  0 ] [ dλ/du ] = [ 1 ]
~~~

Prescribe the midpoint fraction u and solve R = 0 together with cᵀa = u. At the fold the fixed-voltage tangent T is singular, but the augmented system still yields the branch derivatives. Differentiate again to obtain the second derivative. A bracketed Newton iteration locates dλ/du = 0 and checks that the curvature is negative.

The lowest eigenvalues of the even and odd stiffness blocks are dimensionless, normalized by pure bending energy. An odd disturbance has zero slope inner product with the even equilibrium, so the rank-one term vanishes in the odd block. A negative eigenvalue marks loss of stability. Moving along the descending branch is numerical continuation. A slow voltage ramp cannot hold the beam there.

## Independent check

The [Python implementation](../validation/flex.py) uses SciPy collocation directly on the differential equation and its neutral perturbation r. Load k, axial parameter p and its variation Δp are unknowns.

~~~text
r'''' − p r'' − Δp q'' − 2kr/(1−q)³ = 0
Δp = 2δ ∫ q′r′ ds           r(1/2) = 1
~~~

On the left half, impose zero value and slope at the clamp and vanishing first and third derivatives at the center for both q and r. Start two integral states at zero and double their final values by symmetry. Across nine lengths and two models, reducing tolerance from 2 × 10⁻⁶ to 2 × 10⁻⁸ changes voltage by less than 1.45 × 10⁻⁹ V.

The table gives maximum absolute differences from the [collocation reference](../validation/flex-reference.json), with 33 positions per half beam. Both q and r are dimensionless.

| Terms | Fold voltage / V | Deflection q | Neutral mode r |
|---:|---:|---:|---:|
| 1 | 3.009 × 10⁻¹ | 4.582 × 10⁻² | 6.552 × 10⁻² |
| 2 | 8.316 × 10⁻² | 9.827 × 10⁻³ | 3.081 × 10⁻² |
| 4 | 2.925 × 10⁻⁴ | 2.607 × 10⁻⁴ | 1.604 × 10⁻³ |
| 6 | 2.156 × 10⁻⁷ | 3.155 × 10⁻⁶ | 4.244 × 10⁻⁵ |
| 8 | 4.242 × 10⁻¹⁰ | 4.588 × 10⁻⁸ | 2.022 × 10⁻⁶ |
| 12 | 1.251 × 10⁻¹² | 1.038 × 10⁻¹⁰ | 6.596 × 10⁻⁹ |

Voltage converges sooner than the shape and neutral mode. Both methods share physical assumptions. Numerical agreement alone cannot establish experimental accuracy. The [full-data material fit](beam.en.md) supplies the parameters. This section adds no new measurements.

~~~sh
node tools/flex.mjs
node tools/flex.mjs --order 6 --model stretch --lengthUm 240 --midpointPct 54 --profile
node tools/flex.mjs --order 12 --model stress --lengthUm 300 --csv
node --test tests/flex.test.mjs
python -B validation/flex.py
~~~

CSV output contains 66 integer percentages, nine extra points near zero displacement and the fold. Columns include material inputs, displacement, voltage, lowest eigenvalues, two derivatives of normalized load and reference values. The `--profile` option returns 65 spatial samples of the shape and its midpoint derivative. This derivative is a zero-stiffness mode only at the fold.
