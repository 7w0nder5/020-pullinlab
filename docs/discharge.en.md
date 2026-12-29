# 10 · Charge and energy after switch-off

[中文](discharge.md) · [Open experiment](index.html?lang=en#discharge) · [Ideal cut](cutoff.en.md) · [Digital controller](cutoff-hardware.md)

Choose **Load stored-charge example**. Apply a 96% step at damping ratio 0.005 and clock phase 16/32. Threshold 1504 with N = 1 trips at 6.5625 µs. The source disconnects 0.625 µs later at 7.1875 µs.

- With instantaneous voltage removal the plate reaches 66.04% of the initial gap.
- A 14.118 MΩ resistor and a 25% C₀ shunt allow the plate to reach the stop at 8.5475 µs. Terminal voltage is still 1.5306 V.
- Select a point on the graph. The resistor and damper terms accumulate from the cut. The other three terms show the energy still stored. Change the time scale to 0.078125 µs and inspect the new peak.

## Circuit and states

A resistor replaces the ideal voltage source across the actuator. The shunt starts at the plate voltage. It is a separate component from the readout parasitic in section 04. C₀ is the plate capacitance at rest. Motion changes capacitance and hence current, so the voltage across the plates does not generally follow a single fixed exponential. Use the total charge Q. Primes denote derivatives with respect to s.

```text
s = ω₀ (t − t_cut)       u = x/g          v = du/ds
p = Csh/C₀              D = 1/(1−u) + p
a = V/Vπ                q = Q/(C₀ Vπ) = D a
τ = ω₀ R C₀             q′ = −a/τ
u′ = v                  v′ = (4/27) [q/(1+p(1−u))]² − u − 2ζv
E = (u²+v²)/2 + (4/27) q a
E′ = −2ζv² − (8/27) a²/τ
```

The energy scale is the spring stiffness times the squared initial gap. The two negative terms in E′ give damping and resistor power. The page shows the maximum sampled difference between initial energy and the sum of remaining and dissipated energy. Section 09 computes the ideal zero-resistance limit separately.

The [solver](../src/discharge.mjs) advances the logarithm of the charge ratio. Zero initial charge gives zero field throughout. While the charge is appreciable, both the natural period and R C₀ constrain the time step. A positive-to-negative velocity crossing triggers a search for the interior maximum and then the first stop on the rising branch. The batch solver can stop early when the remaining energy is more than 10⁻⁷ below the spring energy 0.8²/2. The live trace and CSV continue to the stop or the end of the window.

## Holdout

At 100 kHz, threshold 1504, N = 1 and delay 32 ticks, 4,124 of the 9,920 sequences see a switch. Of the 3,228 stops avoided under instantaneous voltage removal, the following counts reach the stop again with the indicated loads. Columns give the actuator shunt as a percentage of C₀.

|R C₀ (µs)|0% C₀|25% C₀|100% C₀|
|---:|---:|---:|---:|
|0.078125|196|209|262|
|0.15625|349|376|466|
|0.3125|572|622|766|
|0.625|863|941|1,180|
|1.25|1,212|1,318|1,603|
|2.5|1,514|1,641|1,958|
|5|1,753|1,893|2,233|
|10|1,918|2,062|2,436|

All 640 sequences reaching the stop even after an ideal cut still do so. The 256 switched sequences that were clear under sustained drive remain clear. The other 5,796 see no switch. Phases from each trajectory are correlated. These grid counts cannot establish field failure rates. Leakage, inductance, temperature, actual switch waveforms and contact dynamics are outside the model.

## Reproduction

```sh
node tools/discharge.mjs --rc 32 --shunt 25 --example lost
node tools/discharge.mjs --rc 32 --shunt 25 --example lost --csv
node tools/discharge.mjs --check --refine
python -B validation/discharge.py
node validation/audit.mjs
```

Use T₀/512 ticks for `--rc` and percent of C₀ for `--shunt`. The post-cut CSV lists time, travel fraction, dimensionless velocity, voltage, charge and energy terms in pJ. A blank event time means no stop in the window. The refinement check compares all 98,976 flags across the two resolutions. The [independent run](../validation/discharge.py) requires Python, SciPy, NumPy and g++ with C++17 support. Pass `--cxx` to specify the compiler path. Batch verification integrates charge directly. DOP853 checks event times and energy on eight individual paths.

