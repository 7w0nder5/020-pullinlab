# 36 · Can a single beam mode miss a stop?

[Open the lab](index.html?lang=en#ringLab) · [中文](ring.md) · [Zero-bias modes](spectrum.en.md) · [Exercises 36A–36F](exercises.en.md)

Select **92.5% · Split**. A 240 µm beam starts at rest. The step is 10.085052 V and the damping ratio is 0.025. The orange dashed solution retains one even mode. Its midpoint peaks at 65.0457% of the gap on the sampled grid. The solid teal trace retains four even modes and reaches the stop after about 1.034609 unbiased fundamental periods. The traces nearly coincide for the first half period.

![The single mode turns back and four modes reach the stop. The right plot shows the terminal shape.](ring.png)

- Select **Half cycle**. The dashed violet shape is the first-mode contribution within the multimode solution. Nonlinear coupling changes each modal coordinate, so this component can differ from the separate orange solution.
- At 92.4%, select **Four** and then **Peak**. The sampled midpoint peak reaches 66.0964% of the gap. Select **Six**. The stop now occurs at about 1.245008 periods.
- Select **No damping** and expand the energy panel. Kinetic, elastic and electric potential energies change while cumulative dissipation stays at zero. Switch to **High damping** to see the loss.
- The horizontal axis uses t/T₀. Click the left plot or move the time slider to read the multimode history. Each trace ends at its own stop. Requests beyond the last sample display the endpoint. A clear result covers only four periods.

## From modes to equations of motion

Use the [section 17](flex.en.md) material fits and static pull-in voltage. Let s denote fractional length and q denote deflection divided by the gap. The initial state, beam and voltage are symmetric, so the model retains only even modes, corresponding to modes 1, 3, 5… in section 35. A 16-term bending basis yields mass-normalized zero-bias shapes. Retain 1, 2, 3, 4 or 6 of them. The same static voltage reference is used for each truncation.

~~~text
τ = ω₁(0)t                  T₀ = 2π/ω₁(0)
q(s) = φ(s)ᵀx               J = ∫ φ′ φ′ᵀ ds
D = diag(μ₁, μ₃, …)          m = μ₁
S = xᵀJx                    γ = 6(g/h)²/(1024/5)
λ = λ★ (V/Vπ)²               C/C₀ = ∫ 1/(1−q) ds

m (x″ + 2ζ x′) + Dx + γ S Jx = λ ∫ φ/(1−q)² ds
~~~

Differentiate φ in s and x in τ. The μ values are unbiased eigenvalues. Set γ = 0 to turn off stretching. Viscous damping is mass proportional, with ζ the unbiased fundamental damping ratio. Integrate capacitance over the beam. Substituting midpoint travel for the spatial field changes both charge and force. The stop checks the first upward crossing of 0.8 at the midpoint. No impact dynamics follow.

## Energy over a time step

Use the initial shape as the potential reference. The ideal source holds voltage constant after the step. All terms share one dimensionless energy unit.

~~~text
K = m vᵀv/2
U = xᵀDx/2 + γ S²/4 − λ (C/C₀ − 1)
Δx = Δτ v̄
m Δv = −Δτ [2mζ v̄ + D x̄ + γ (S₀+S₁) Jx̄/2
                   − λ ∫ φ / ((1−q₀)(1−q₁)) ds]
ΔW = 2mζ Δτ v̄ᵀv̄
~~~

Bars denote endpoint averages. Taking the inner product of the velocity equation with v̄ gives ΔK + ΔU + ΔW = 0. The product of endpoint gaps in the force recovers the exact difference of reciprocal gaps. The [solver](../src/ring.mjs) uses 1,024 steps per cycle and Newton iteration on the velocity increment. A crossing triggers bisection and a fresh dynamics solve over a shorter step. The energy residual checks discrete balance. It cannot detect every spatial truncation error.

## Independent integration and truncation

The [Python implementation](../motion/reference.py) evaluates the analytic unbiased shapes with initial tension p. Write r = s − 1/2 and a² = b² + p. Solve for a root in each interval ((2j+1)π, (2j+2)π), starting at j = 0.

~~~text
b sin(b/2) + a tanh(a/2) cos(b/2) = 0
φ ∝ cos(br) − cos(b/2) cosh(ar) / cosh(a/2)
(1024/5) μ = a² b²
~~~

Gaussian quadrature normalizes the shapes. Adaptive DOP853 integration uses a terminal event at the midpoint stop. The [archive](../motion/motion.gz) below uses the 240 µm beam with stretching and ζ = 0.025. Times are in T₀. A dash means no stop within four periods.

| Even modes | 92.4% | 92.5% |
|---:|---:|---:|
| 1 | — | — |
| 2 | — | — |
| 3 | — | 1.065431 |
| 4 | — | 1.034615 |
| 6 | 1.245027 | 1.014338 |
| 8 | 1.212540 | 1.010185 |
| 12 | 1.201042 | 1.008518 |
| 16 | 1.199255 | 1.008249 |

The [audit](../motion/audit.mjs) reads 160 trajectories and 12,026 sample times. The lab supports 154 of these trajectories and 11,810 sample times. Both time resolutions agree with the independent solver on 76 stops and 78 clear windows. The other six trajectories cover the 8, 12 and 16 mode rows above. A manual setting without a reference is labeled accordingly.

| Largest absolute difference | 1,024 steps per period | 2,048 steps per period |
|---|---:|---:|
| Midpoint / gap | 7.38 × 10⁻⁵ | 1.82 × 10⁻⁵ |
| Normalized midpoint speed | 7.80 × 10⁻⁴ | 1.95 × 10⁻⁴ |
| C/C₀ | 1.14 × 10⁻⁴ | 2.85 × 10⁻⁵ |
| Dissipation | 9.38 × 10⁻⁶ | 2.35 × 10⁻⁶ |
| Stop time / T₀ | 1.94 × 10⁻⁵ | 4.71 × 10⁻⁶ |

Bounds are rounded upward. Even the high-order checks retain finitely many modes. All runs use the same static material fits, without dynamic calibration of frequency or damping.

~~~sh
node tools/ring.mjs --case split
node tools/ring.mjs --voltagePermille 924 --count 6
node tools/ring.mjs --case early --shape --csv
node tools/ring.mjs --lengthUm 300 --model stress --csv
node --test tests/ring.test.mjs
node motion/audit.mjs
python -B motion/reference.py
~~~

`--tick` selects a multimode record from 0 to 4096. Omit it for the example cursor. The last step may be shorter than a regular interval. Use the actual CSV time. The last command recomputes and checks the archive with NumPy and SciPy.
