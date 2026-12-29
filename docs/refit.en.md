# 18–19 · From calibration to measurement design

[中文](refit.md) · [Refit](index.html?lang=en#refit) · [Plan measurements](index.html?lang=en#allocation) · [Beam equation](flex.en.md) · [Readings and license](beam.en.md)

## How much do additional terms improve prediction?

Section 17 keeps material parameters fixed. Here each shape order gets a fresh fit to the same nine lengths. Withhold all readings at one length and fit the other eight group means. RMSE uses the nine held errors. The remaining columns come from a separate fit to all nine groups.

| Model | Terms | RMSE / V | E / GPa | σ / MPa | Condition number |
|---|---:|---:|---:|---:|---:|
| Bending + tension | 1 | 0.154974 | 102.806 | 3.2297 | 12.79 |
| Bending + tension | 12 | 0.153273 | 97.750 | 3.3494 | 14.51 |
| With stretching | 1 | 0.159187 | 33.372 | 3.3707 | 10.73 |
| With stretching | 12 | 0.157458 | 33.218 | 3.6659 | 11.89 |

Held RMSE falls by about 1.7 mV for both models. Choose **With stretching**, **12** and **240**. The prediction is 11.1543 V against a measured mean of 11.3700 V. This residual persists even after reducing discretization error. Additional terms alone cannot resolve material uncertainty.

## Derivatives at a fold

The [refit solver](../src/refit.mjs) expresses the initial tension relative to bending stiffness through b. At fixed b the predicted voltages scale with the square root of Young’s modulus. Eliminate this scale analytically using only the training lengths.

~~~text
b = 12σL₀² / (Eh² H)                L₀ = 260 µm, H = 1024/5
yᵢ(b) = Vᵢ(E = 1 GPa, b)
α = Σ yᵢ Vᵢ,obs / Σ yᵢ²             E / GPa = α²
Vᵢ,fit = α yᵢ
yᵢ′ / yᵢ = (Lᵢ/L₀)² zᵀJa / [2 zᵀ(a + p Ja/H)]
~~~

In the [section 17 notation](flex.en.md), z is the neutral mode with unit midpoint deflection. Multiply the differentiated equilibrium by zᵀ. The shape derivative drops out since zᵀT = 0. A safeguarded Gauss–Newton iteration searches [0,3.7] in b. Each of two models and seven orders has one complete fit and nine held fits. All 140 solutions lie inside the interval. The condition number is the ratio of the largest and smallest singular values of the two-column voltage sensitivity matrix below.

## Allocating nine measurements

In section 19 select a minimum of **5** lengths. Nine nonnegative counts summing to nine give C(17,8) = 24,310 allocations. Of these, 14,605 cover at least five lengths. The counts below correspond to 220, 230, …, 300 µm.

| Error scale | One each | Optimal counts for at least five lengths | Worst D-efficiency |
|---|---:|---|---:|
| Equal | 65.83% | 4, 0, 0, 0, 0, 1, 1, 1, 2 | 92.92% |
| Population SD within each length | 44.08% | 3, 0, 1, 0, 1, 0, 1, 0, 3 | 81.84% |

![Allocation efficiency and coverage](allocation.en.png)

Select **Use optimum**, then change the minimum. Your plan stays in place and the page reports whether it meets the new requirement. Choose a source and destination and select **Move one**. This preserves the nine-reading budget. At a minimum of two lengths, the endpoint allocations of 4 and 5 readings or their reverse tie. The first count vector in lexicographic order is displayed.

### Scoring

Each of the two 12-term models supplies one complete fit and nine held fits. For each of these 20 scenarios k, compute the voltage sensitivities at every length i. Let nᵢ count readings and let sᵢ denote either a common positive scale or the population SD of five readings at that length. Assume independent measurement errors.

~~~text
jᵢ = ( ∂Vᵢ / ∂log E, ∂Vᵢ / ∂log σ ) = ( Vᵢ/2 − α b yᵢ′, α b yᵢ′ )
M(n) = Σᵢ nᵢ jᵢᵀjᵢ / sᵢ²
det M = Σᵢ<ⱼ nᵢ nⱼ (jᵢ₁jⱼ₂ − jᵢ₂jⱼ₁)² / (sᵢsⱼ)²
D(n) = minₖ √( det Mₖ(n) / maxₘ det Mₖ(m) )
~~~

The denominator uses all 24,310 allocations. Maximize the score subject to the selected minimum coverage. The exponent is 1/2 for two fitted parameters. Cauchy–Binet expresses the determinant as a sum over length pairs and gives an exact zero for a single length. This efficiency measures local parameter information. Endpoint repeats leave no interior lengths for model checks, and the five-reading SD estimates have sampling error. These plans have not been executed on hardware.

## Reproduction

~~~sh
node tools/refit.mjs --check
node tools/refit.mjs --model stretch --order 12 --lengthUm 240
node tools/refit.mjs --csv
node tools/refit.mjs --plan --noise observed --minimum 5
node tools/refit.mjs --plan --noise observed --counts 3,0,1,0,1,0,1,0,3 --csv
node --test tests/refit.test.mjs
python -B validation/refit.py
python -B validation/allocation.py
~~~

The [independent fit](../validation/refit.py) builds a Chebyshev interpolant from 33 boundary value solutions per model, fits the two log material parameters directly and solves the boundary value problem again for each full and held target. Voltage interpolation discrepancies stay below 3 × 10⁻¹² V. The [allocation reference](../validation/allocation.py) uses five-point centered differences, stars and bars enumeration and direct matrix determinants. Every one of the [48,620 scores](../validation/allocation-scores.gz) agrees within 5.1 × 10⁻¹⁰ absolute error. The decompressed file contains little-endian doubles, equal scales first and grouped scales second, in lexicographic count order within each block.

The [CLI](../tools/refit.mjs) exports 126 held predictions or the current plan and the eight constrained optima. Limiting scenarios 0 and 10 denote full fits. Indices 1–9 and 11–19 refer to held groups by increasing length.
