# 37 · A deflection bound without a fixed time horizon

[Open the lab](index.html?lang=en#barrierLab) · [中文](barrier.md) · [Four-cycle transient](ring.en.md) · [Exercises 37A–37F](exercises.en.md)

Select **9.708 V · Pass** for the 240 µm model with stretching. All three margins pass. Under the assumptions below, every point of the beam stays strictly below 68% travel toward the electrode for as long as the solution exists. Choose **Add 1 mV**. Only the bending test passes. This method no longer yields a bound. Whether the beam reaches the stop remains open.

![Voltage limits for different travel bounds with the three margins at right](barrier.png)

- The white horizontal line is the applied step. The white dot is the limit at the selected bound. Click the plot or move the slider to adjust travel. The curves connect 79 whole percentages. The segments between them have no certificate.
- Select **9.5 V · Tightest**. The first passing bound is 58%. Select 30% instead. That test fails, while the panel below still reports the 58% bound found along the curve.
- Clear **Use clamp correction**. The highest verified step falls from 9,708 mV to 9,274 mV. The same beam and boundary conditions apply. The estimates use different amounts of information.
- **Highest** sets both travel and voltage. **Tightest** selects the first passing bound at the current voltage. **Limit + 1 mV** tests the next millivolt for the selected multipliers.

## Assumptions and scope

Use the continuous model of [section 17](flex.en.md). Both ends are clamped. An ideal constant voltage step acts on a flat beam initially at rest. Let s be fractional length and q be displacement toward the electrode divided by the initial gap. Assume that q belongs to H² in space, maximum deflection varies continuously in time, kinetic energy is nonnegative and total energy cannot increase. The argument allows local negative travel, asymmetric profiles and nonmonotone motion.

Use the initial shape as zero potential. Let p denote initial tension, γ stretching and k nonnegative electric load in dimensionless units. Write E, σ, h, Lᵦ and g₀ for modulus, stress, thickness, beam length and gap. Integrals span the unit length.

~~~text
p = 12 σ Lᵦ²/(E h²)        γ = 6(g₀/h)² or 0
k = 6 ε₀ Lᵦ⁴ V²/(E h³ g₀³)
U = ∫ q″²/2 + (p/2) ∫ q′² + (γ/4)(∫ q′²)² − k ∫ q/(1−q)
~~~

Suppose max q reaches A for the first time, with 0 < A < 0.8. Proving U > 0 at this point contradicts nonpositive total energy. The result applies while such a solution exists. It does not establish global existence or account for changing drive, external disturbances or errors in material fits. It cannot set an operating voltage for a physical device.

## Bending, stretching and electric potential

Write y = q/A, S = ∫ y′² and B = ∫ y″². At any maximizer r we have y = 1 and y′ = 0. Cauchy–Schwarz on each side gives S ≥ 1/r + 1/(1−r) ≥ 4. On a segment of length h₁ with zero end slopes and a unit difference in height, the minimum bending integral is 12/h₁³. The minimizer is 3t² − 2t³ in the local fractional coordinate t. Its second derivative is orthogonal to the second derivative of the remainder. Adding both sides gives B ≥ 192.

~~~text
g(y) = √((1−y)/(1−Ay))
∫ q/(1−q) = A (1−∫ g²)/(1−A)
J = ∫₀¹ g(z) dz = Σᵢ₌₀…∞ 2 Aⁱ / ((2i+1)(2i+3))
∫ g(y)|y′| ≥ 2J
~~~

Apply the total variation bound to a primitive of g on both sides of the maximum. Expanding (1−Az)⁻¹ᐟ² and integrating term by term gives the series. The software uses the first 48 positive terms, rounding each down to 12 decimals. Call this sum j.

## Clamp correction

Choose c,d ≥ 0. On a strip of length ℓ at each end, set w = (1−distance to clamp/ℓ)², with w zero elsewhere and 0 < ℓ ≤ 1/2. Let m = ∫ w = 2ℓ/3 and n = ∫ w² = 2ℓ/5. Use g ≥ 1−max(y,0) and integrate from the zero displacement and slope at each clamp. Reversing the order of integration gives the single-end kernel K.

~~~text
K(t) = (ℓ−t)⁴/(12ℓ²) + c(ℓ−t)³/(3ℓ²)
C = 2 ∫₀ˡ K² dt = (2ℓ³/9)(ℓ²/144 + cℓ/16 + c²/7)
∫ w(g−c|y′|) ≥ m−√(CB)
~~~

The last step uses Cauchy–Schwarz. Expanding ∫(g−c|y′|−dw)² ≥ 0 gives

~~~text
∫ g² ≥ 4cj − c² S + 2d(m−√(CB)) − d²n
~~~

The basic bound sets d = 0. The correction retains the endpoint weight without changing the physical beam.

## Three signs in the decision record

Take H ≥ √(192C), rounded upward to 12 decimals. Use 2√(CB) ≤ H(1+B/192) and the tangent inequality S² ≥ 2S₀S − S₀² at S₀ ≥ 4.

~~~text
L = k/(A(1−A))
e = 96 + 2p + γA²(2S₀−S₀²/4)
f = 1 − 4cj + 4c² + 2d(H−m) + d²n
b = 96 − LdH
s₁ = (p + γA² S₀)/2 − Lc²
r₁ = e − Lf
U/A² ≥ b(B/192−1) + s₁(S−4) + r₁
~~~

The test requires b ≥ 0, s₁ ≥ 0 and r₁ > 0. These are the bending, axial and potential margins. Both e and f are positive in this archive. All three margins are nonincreasing in squared voltage. Each limit passes and its successor fails. A limit belongs to a stored set of multipliers. It makes no claim of global optimality or exact dynamic pull-in voltage.

## Reproduction

The [search and fraction checks](../barrier/certify.py) use numerical optimization to choose c, d, ℓ and S₀ and round them to millionths. The [archive](../barrier/bounds.json) covers 18 length and model combinations, 79 travel levels and two estimates. Both the browser and the [Node.js audit](../barrier/audit.mjs) recompute the fractions using BigInt. Material constants use the archived decimals and ε₀ uses 8.8541878128 × 10⁻¹². The audit checks adjacent voltages for all 2,844 entries. The clamp correction improves the peak limit by 323 to 548 mV across families.

Download a decision record and substitute its path for `barrier.json`. The [standalone replay](../barrier/replay.py) uses the Python standard library and files in the package. It checks material data, weights, exact fractions and verdicts. An inconclusive decision can still be a valid record.

~~~sh
node tools/barrier.mjs --case edge
node tools/barrier.mjs --mv 9709 --record
node tools/barrier.mjs --lengthUm 300 --model stress --csv
node barrier/audit.mjs
node --test tests/barrier.test.mjs
python -B barrier/replay.py barrier.json
python -B barrier/replay_test.py
python -B barrier/certify.py
~~~

The last command requires SciPy and checks the stored multipliers. The optional `--write` flag runs a new optimization and replaces the archive. Omit it to verify this version.
