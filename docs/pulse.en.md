# Section 41 · Does a travel bound survive switch-off?

[Workbench](index.html?lang=en#pulseLab) · [中文](pulse.md) · [Continuous beam](barrier.en.md) · [Material pairs](robust.en.md)

## Try the boundary

Select stretching, a length of 240 µm, 67% travel and a shunt equal to 25% of the initial beam capacitance. Let R be the series charging resistance and Cg₀ the capacitance of the flat beam. A tick lasts R Cg₀ / 1024. Switch off after 1024 ticks. All voltages below refer to the source.

- Bounding bending and axial terms separately gives 13847 mV. Using the same shape for both raises the limit to 14761 mV.
- Add 1 mV. The 67% test becomes inconclusive, while 68% still passes. Remove one tick and 67% passes again.
- Remove the shunt. The last passing width at 14761 mV drops to 870 ticks. For short pulses the shunt affects the charge bound. For arbitrary duration the fixed shunt cancels out.
- At 6283 mV any duration passes the 67% test. At 6284 mV the last slider setting of 8192 ticks still passes. This alone gives no guarantee beyond the slider.

The left graph clips at 24 V. The white point marks the input. The right graph relates the normalized charge bound Z to the mechanical energy factor F. The dashed line marks the branch change at the initial capacitance. Curves and rounded labels aid reading. Integer comparisons determine the verdict. A zero-width pulse has no finite voltage ceiling and its CSV limit is blank. The material link transfers model, length, bound and fit ID while preserving the separate ideal step input in section 38.

## Circuit assumptions

Use the clamped beam, mechanical energy scale and p and γ from [section 37](barrier.en.md). The normalized displacement q points toward the electrode on a unit span. Start flat, stationary and uncharged. Apply one positive constant source voltage V through R > 0. After cutoff allow only passive release of nonnegative charge. Keep the parallel capacitor fixed. Exclude external mechanical input, switching energy injection and recharge.

Energy and charge are absolutely continuous within each phase. Charge is continuous at cutoff and total energy has no upward jump. Total capacitance stays positive and continuous. Maximum displacement is continuous in time. The result applies while a solution satisfying these assumptions exists. Zero voltage produces no motion from rest. The derivation uses V > 0.

~~~text
τ = t/(R Cg₀)                          T = pulse ticks / 1024
z = Q/(Cg₀ V)                          b = shunt capacitance / Cg₀
c = ∫1/(1−q) + b                       c₀ = 1+b
cₐ = 1/(1−A)+b                         λ = 6 ε₀ L⁴ V²/(E h³ g₀³)
H = M + λ z²/c                         H′ ≤ 2λ zz′/c
~~~

M is the nonnegative sum of kinetic and elastic energy. The power inequality must hold in both phases. During drive z′ = 1−z/c. During discharge z′ ≤ 0. Suppose max q first reaches A. Until and including that instant c ≤ cₐ. Comparison of the scalar charging equations bounds charge during drive by Z = cₐ(1−exp(−T/cₐ)). Even if the first crossing precedes cutoff we may use the full pulse width as an upper bound.

### Two charging regimes

Initially z′ is positive. While z increases,

~~~text
(H/z²)′ ≤ −2M z′/z³ ≤ 0.
~~~

The initial right limit follows from λ/c ≤ H/z² ≤ λ/min₍₀≤s≤τ₎ c(s), using the integrated power inequality on the right. Thus H ≤ λ z²/c₀ and c ≥ c₀. As long as z < c₀ this implies z′ > 0, so the argument continues to the first arrival at c₀ or cutoff.

After reaching c₀ we have (H−2λz)′ ≤ −2λ(z′)² and hence H ≤ λ(2z−c₀). If charge falls again, 2z−c₀ ≤ z²/c₀ still applies. Combining both regimes gives

~~~text
f(z) = z²/c₀     (z ≤ c₀)
     = 2z−c₀     (z ≥ c₀)
F(z) = f(z)−z²/cₐ
M ≤ H−λz²/cₐ ≤ λ F(Z).
~~~

The last step uses monotonicity of F on [0,cₐ]. During discharge (H−λz²/cₐ)′ ≤ 2λzz′(1/c−1/cₐ) ≤ 0, preserving the bound. To cover arbitrary duration take Z = cₐ, giving F = A/(1−A).

## Elastic energy required to reach A

Let y = q/A, B = ∫(y″)², S = ∫(y′)² and g = γA². Elastic energy divided by A² is B/2 + pS/2 + gS²/4. Separate bounds B ≥ 192 and S ≥ 4 give 96+2p+4g. To retain the connection between these integrals, choose a tangent point x and set P = p+gx. Then

~~~text
B/2 + pS/2 + gS²/4 = (B+P S)/2 − gx²/4 + g(S−x)²/4.
~~~

Split the span at any maximum. Each segment has zero end slopes and a unit height difference. Orient a segment of length l upward. Write a = √P and D(l) = l−2 tanh(al/2)/a. The slope minimizing quadratic energy is

~~~text
y′(s) = [1 − cosh(a(s−l/2))/cosh(al/2)] / D(l).
~~~

It integrates to one, vanishes at the endpoints and solves −(y′)″+P y′ = P/D(l). Subtracting this slope leaves a zero-integral residual. Integration by parts cancels the cross term, so the minimum is P/(2D(l)). Set u = al/2 and t = tanh u. Then 2D′²−D D″ = 2t[t−u(1−t²)] > 0 because the bracket starts at zero and has derivative 2ut(1−t²). Thus 1/D is strictly convex and equal halves minimize the two-segment sum. Write J(P) = P/D(1/2).

Dropping the squared residual gives the lower bound J(P)−gx²/4. Evaluating the same two-half trial shape gives an upper bound. J is concave as an infimum of affine functions of P. The trial value of S lies between twice the forward and backward secant slopes. Outward bounds with step 0.0001 bound the squared residual. The method requires P > 0.0001, satisfied throughout the archived fits.

## Reproduction

The [mechanical brackets](../pulse/mechanical.py) use the two models, nine lengths, 79 travel levels and ten fits from section 38. Tangents use integer millionths. Square roots are enclosed on a 10⁻²¹ grid. For a lower bound on exp(x), round 1+x/2⁵⁶ and each of 56 successive squares down to 112 binary fractional bits. Lower bounds for positive and negative exponents enclose the hyperbolic tangent. A lower bound on the negative exponential gives an upper charge bound.

Divide the elastic energy required to reach A by λ per squared millivolt and multiply by 10⁶. Each of 14,220 stored integer pairs differs by at most 2. Use the smallest lower endpoint U over the ten fits. A pass requires `10⁶ × mV² × F(Z) < U`. In physical units the elastic energy is affine in the two material parameters, so the result extends to the within-model convex hull in section 38. Here the selected length is fixed. Convert normalized duration using the corresponding R and Cg₀.

The [60-digit decimal check](../pulse/decimal_check.py) computes the trial shape’s slope integral directly and verifies 45,504 voltage limits. Recheck exported JSON with the Python standard library. An inconclusive record can also be internally consistent. The test gives neither time to contact nor a device rating.

~~~sh
node tools/pulse.mjs --case edge
node tools/pulse.mjs --case next --csv --timing
node tools/pulse.mjs --case delay --record
node pulse/audit.mjs
node --test tests/pulse.test.mjs
python -B pulse/mechanical.py
python -B pulse/decimal_check.py
python -B pulse/test_replay.py
python -B pulse/replay.py pulse.json
~~~

Use the downloaded record path in the final command.

