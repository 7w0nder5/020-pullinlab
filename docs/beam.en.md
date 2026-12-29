# 15–16 · Inverting static pull-in measurements

[中文](beam.md) · [Compare models](index.html?lang=en#beam) · [Choose readings](index.html?lang=en#repeats) · [Home](../README.en.md)

## Hold out an entire length

In section 15 choose **Bending + tension** and **240**. All five readings for this length are excluded. The other eight group means predict 11.156 V, a difference of −0.214 V from the measured mean of 11.370 V. Change the model to move the diamonds. Each green line spans the smallest and largest readings in a group.

Holding out a length prevents the other four readings of that same length from entering a training fold. Each length gets equal weight. The error column below uses nine held predictions. The material columns use a separate fit to all nine groups.

| Model | Held RMSE / V | Full E / GPa | Full σ / MPa |
|---|---:|---:|---:|
| Bending, V proportional to L⁻² | 0.79257 | 308.55 | fixed at 0 |
| Tension, V proportional to L⁻¹ | 0.39658 | fixed at 0 | 4.828 |
| Power law, fitted exponent 1.328 | 0.13696 | — | — |
| Bending + tension | 0.15497 | 102.81 | 3.230 |
| With stretching | 0.15919 | 33.37 | 3.371 |

The power law gives the lowest error here and has no material parameters. Including stretching changes the fitted modulus by a factor of more than three while changing the held error by only 0.0042 V. Independent information about deformation or stiffness would help distinguish the models.

## One assumed shape

Use a normalized coordinate s along the beam of length L. Integrate from 0 to 1. Let b, h and g denote width, thickness and initial gap. Let u be midpoint deflection divided by g and σ the uniform initial tensile stress. Both displacement and slope vanish at each end. The model omits fringing fields, initial curvature and local material variations.

~~~text
φ(s) = 16 s² (1−s)²            J = ∫ φ′² ds = 512/105
w(s) = guφ(s)                  H = ∫ φ″² ds = 1024/5
K₁   = Ebh³H/(12L³) + σbhJ/L
K₃   = EbhJ²/(2L³)
F(u) = ∫ φ/(1−uφ)² ds
V²   = 2g³ (K₁u + K₃g²u³) / (ε₀bL F(u))
~~~

K₁ multiplies midpoint displacement. Only the stretching model includes the cubic coefficient K₃. The first peak of squared voltage ends the stable branch. Set a = K₃g²/K₁ and solve (1+3au²)F − (u+au³)F′ = 0. The page uses a safeguarded Newton iteration with 128 Simpson intervals on the half beam. For each trial fraction of stiffness due to tension at 260 µm, the optimal voltage scale follows by linear least squares. Search [0,1] for the fraction and check both endpoints. The empirical power exponent ranges from 0 to 4.

## Change one observation

Select **Minimum E** in section 16. Selection #1953000 gives −3.429 GPa. With both coefficients constrained to be nonnegative, the optimum moves to E = 0. Refitting the stress along that boundary gives 4.999 MPa. RMSE in squared voltage rises from 4.6519 to 4.6578 V². A boundary solution gives no evidence of zero material stiffness.

Choose **220 µm · 12.27 → 12.32 V**. The inferred E becomes +0.181 GPa. Each length offers four alternative observations for a total of 36 single changes. The page counts those reversing the sign, then offers the smallest voltage change with ties resolved by lowest ID.

This experiment uses the linear bending and tension model and minimizes residuals in squared volts. The equation becomes V² = A E + B σ with columns determined by geometry and electrostatics. Apply the two-column least-squares projection to all 5⁹ = 1,953,125 selections. IDs start at 0, with the 220 µm choice in the least significant base-five digit. Equal readings at different positions remain distinct. Five IDs give negative moduli, namely 1562250, 1562375, 1952750, 1952875 and 1953000. No selection gives negative stress. The 5th and 95th percentiles of E are 51.94 and 146.97 GPa. The tables do not establish pairings across lengths. The counts describe selection sensitivity and give no device failure probability.

## Source and reproduction

Wan-Chun Chuang, Yuh-Chung Hu, Pei-Zen Chang (2012). [CMOS-MEMS Test-Key for Extracting Wafer-Level Mechanical Properties](https://www.mdpi.com/1424-8220/12/12/17094). *Sensors* 12(12), 17094–17111. [DOI 10.3390/s121217094](https://doi.org/10.3390/s121217094) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

The [transcription](../data/processed/beam-2012.json) retains five readings per length, printed means and standard deviations from Tables 5–7. Voltages use integer centivolts. Width 5 µm, thickness 0.53 µm and gap 1.93 µm are stored in nanometers. The 240 µm group has a printed mean of 11.36 V and SD of 0.23 V. The displayed readings yield 11.37 V and a population SD of 0.23537 V. All calculations use the displayed readings. PullInLab adds the fitted models, held predictions and selection analysis. Static measurements on these beams cannot validate switching dynamics, sampling timing or the FPGA board.

~~~sh
node tools/beam.mjs --model stress --lengthUm 240
node tools/beam.mjs --csv
node tools/beam.mjs --combination 1953000 --diagnostic
node tools/beam.mjs --combination 1953001 --csv
node tools/beam.mjs --spread
node --test tests/beam.test.mjs
python -B validation/beam.py
~~~

The [independent calculation](../validation/beam.py) uses NumPy and SciPy in SI units, 80-point Gauss quadrature, Brent root finding and direct material fitting. By default it checks the [reference results](../validation/beam-reference.json). The browser and CLI share the [beam model](../src/beam.mjs) and [selection analysis](../src/beam-spread.mjs). The first CSV contains 45 held predictions. The second records nine selected observations and both sets of residuals.
