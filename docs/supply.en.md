# Source resistance, moving capacitance and switch-off

[Section 21](index.html?lang=en#supply) · [中文](supply.md) · [Drain model](discharge.en.md) · [Exercises](exercises.en.md)

## Two cuts at tick 352

Choose **Residual stop**, then **Stop avoided**. Both use a step to 102% Vπ, damping ratio 0.025, natural frequency 100 kHz, threshold 1504, persistence one, offset zero, a 0.25 C₀ terminal shunt and a 16-tick drain constant. One tick is T₀ / 512, or 19.53125 ns.

| Quantity | Four source ticks | Eight source ticks |
| --- | ---: | ---: |
| Rₛ / MΩ | 1.7647 | 3.5294 |
| Trip / µs | 6.250 | 6.250 |
| Cut / µs | 6.875 | 6.875 |
| Travel at cut / gap | 71.319% | 61.821% |
| Speed at cut / (m/s) | 0.5067 | 0.3019 |
| Terminal voltage at cut / V | 4.5652 | 4.7359 |
| Total charge at cut / fC | 755.200 | 601.567 |
| Stop under sustained drive / µs | 7.1634 | 7.7296 |
| Protected path | Stop at 7.1842 µs | Peak 73.22%, clear in the window |

The eight-tick case has a higher voltage at the cut and a wider gap. Field strength depends on both. The plate enters discharge with less charge and lower speed. The digital trip occurs on the same sample despite different continuous motion.

**Return current** uses 96% Vπ and 32 source ticks. Choose **Peak return**. At tick 637, terminal voltage reaches about 5.1271 V against a 4.9671 V command. Recorded current is −11.330 nA. As the plate moves back and capacitance falls, charge returns through the resistance to an ideal source capable of sinking current. Net input work decreases while heat continues to accumulate.

**Slow charge** uses 102% Vπ and 256 source ticks. Peak travel under sustained drive reaches 52.53% within twelve cycles. A finite window cannot establish long-term stability.

## Circuit and state equations

A moving capacitance C₀/(1−u) and a fixed shunt p C₀ share one terminal. A voltage source charges the pair through Rₛ. The switch disconnects the source and connects the drain Rᴅ with no overlap, dead time or charge injection. Let s = ω₀t, u = x/g and v = du/ds. Total charge q is in units of C₀Vπ. Terminal voltage e and command a are in units of Vπ. Initial u, v and q are zero.

```text
e  = q (1−u) / [1 + p (1−u)]
u′ = v
v′ = (4/27) [q / (1 + p (1−u))]² − u − 2ζv
q′ = (a − e) / (ω₀ R C₀)
```

Before switching, R = Rₛ and the command is a step or linear ramp. After switching, R = Rᴅ and a = 0. Voltage, charge and mechanical state are continuous. Current may jump. The cut tick displays the value just after the switch. The white dashed command remains visible for comparison. Resistance settings refer to C₀. Actual terminal capacitance varies with position.

An independent displacement sensor uses the same front end as section 09. Its state satisfies z(0) = 1 and z′ = (1/(1−u)+0.25)/1.25 − z. Sample every 32 ticks at the selected offset. Round 1024z to the nearest integer and saturate at 0–8191. A streak of N high codes latches the first trip. Delay D counts physical ticks, with same-edge action at D = 0. Sampling continues after the cut without retriggering. Interpolating a stop adds no sample.

## Energy and verification

Divide energy by k g². Mechanical energy is (u²+v²)/2 and electric energy is (4/27)qe. Integrate source power (8/27)aq′, resistor heating (8/27)ω₀RC₀(q′)² and mechanical damping 2ζv² in dimensionless time. The cursor converts these values to pJ. The residual is stored energy plus losses minus net source work. The page reports its largest absolute normalized value over the recorded points.

The [charge solver](../src/supply.mjs) uses fourth-order Runge–Kutta with a base step no larger than either T₀/1024 or the active RC₀ divided by 64. At a velocity reversal it locates the peak first and checks the rising segment for a stop. Both paths terminate at 80% travel or twelve cycles.

The [independent SciPy solver](../validation/supply.py) evolves terminal voltage in SI units with derivatives scaled by 10⁻⁶ for microsecond time. For total capacitance C and its position derivative Cₓ, it uses dV/dt = (I − V Cₓ dx/dt)/C and electrostatic force V²Cₓ/2. The DOP853 integration splits at the end of the ramp and again at the physical switch. It computes its own ADC codes, trips and switching times.

The [reference](../validation/supply-reference.gz) covers 369 paired cases. It combines ten drive and device configurations with eight source constants and three shunts, adds 32 offsets by four rules on one configuration, and includes a zero-drive control. Each of three step sizes checks 61,194 ADC codes and 8,310 nine-component state vectors, along with trips, cuts, peaks and stops. Counts include selected ticks and final states on both paths, even when prefixes coincide.

| Base-step check | Maximum absolute difference or residual, rounded up |
| --- | ---: |
| Travel / gap | 4.25 × 10⁻¹⁰ |
| Terminal voltage / Vπ | 2.33 × 10⁻¹⁰ |
| Charge / (C₀ Vπ) | 1.26 × 10⁻⁹ |
| Stop time / T₀ | 1.29 × 10⁻⁹ |
| Energy residual / (k g²) | 3.05 × 10⁻¹⁰ |

Of 186 actual switches, 121 avert a stop, 55 still reach it and 10 occur on paths that were clear under sustained drive. The other 183 cases comprise 46 quiet paths, 87 missed stops, 49 late commands and one command beyond the window. These deliberately selected cases cannot establish a field failure rate. Source current limits, reverse blocking, contact rebound, sensor loading, switching transients and other parasitics remain outside this model.

## Reproduce

```powershell
node tools/supply.mjs --case residual
node tools/supply.mjs --case safe --csv
node tools/supply.mjs --case returnFlow --sweep
node tools/supply.mjs --case slow
node validation/supply.mjs --refine
python -B validation/supply.py
```

The [CLI](../tools/supply.mjs) also accepts `--config FILE` with exactly `config`, `drive` and `supply`. See the [four examples](../src/supply.mjs). The CSV labels the continuous drive as `sustain` and the switched path as `protect`. Times are in microseconds. Positive current enters the terminal and charge includes the shunt. A blank `tick` marks an interpolated stop and blank `adc_code` means there was no sample. Projects keep the six circuit settings. The cursor is placed automatically when reopening.
