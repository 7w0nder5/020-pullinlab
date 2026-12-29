# Lab 42 · Can the beam reach the stop after switch-off?

[Open the lab](index.html?lang=en#portLab) · [中文](port.md) · [Pulse bound](pulse.en.md) · [Modal dynamics](ring.en.md)

![A beam continues to move after disconnection. Six resistors share one initial drive.](port.png)

## Compare two resistors

Select **Delayed stop**. The 300 µm beam starts flat, stationary and uncharged. Use 18 V, fit 1, four even modes and zero damping. A 1533-tick pulse with source divisor 8 switches at 1533/8192 fundamental periods, between nominal samples.

Select **Switch**. Midpoint travel is just 9.260% of the gap, but the terminal still carries 73.358% of supply. The red dashed line marks the 80% stop. The white source-work trace on the right stops rising when the switch opens. Field energy can still become mechanical energy as the resistor dissipates heat.

| Drain divisor | Peak travel | First stop t/T₀ |
| ---: | ---: | ---: |
| 1 | 80% | 0.397340 |
| 2 | 80% | 0.429469 |
| 4 | 67.241% | — |
| 8 | 54.738% | — |
| 16 | 45.834% | — |
| 32 | 40.463% | — |

Click a divisor or focus it and press Enter. Doubling the divisor halves the resistance. Select 4, jump to **Peak**, then to **End**. The two events occur at different times. Each time axis ends at its own stop or at four periods. Drain heat in the table is cumulative to each endpoint. Check the duration before comparing heat across rows. A dash indicates that the event did not occur in the observed window.

**Late switch** uses a 280 µm beam. All six drains reach the stop after switch-off. **Stop first** changes only the length to 300 µm. All six runs stop during charging and the actual cut is blank. Follow **Lab 41 boundary** to the continuous bound. The 14761 mV pulse passes the 67% test. The two pages share model, length, voltage, width, shunt and travel threshold. Lab 42 uses one fit at a time. Fit 0 uses all lengths and IDs 1–9 each omit one length, as in [lab 38](robust.en.md).

## Coupling charge to motion

Use the dimensionless mechanical parameters, 16-term basis and energy scale of [lab 36](ring.en.md). T₀ is the unbiased fundamental period for the selected material and length, Cg₀ the flat beam capacitance. Each phase sets R Cg₀ = T₀/d with its own divisor d. One pulse tick equals the charging R Cg₀ divided by 1024. The fixed shunt ratio is b. The supply e equals 1 while charging and 0 during discharge. Vs is the source amplitude and λ its load parameter. The zero-supply convention sets both v and z to zero.

~~~text
τ = 2πt/T₀       q(s) = φ(s)ᵀx          m = μ₁
a = d/(2π)        c = b + ∫1/(1−q) ds    z = Q/(Cg₀ Vs)
v = z/c           z′ = a(e−v)            S = xᵀJx
m(x″ + 2ζx′) + Dx + γ S Jx = λ v² ∫φ/(1−q)² ds

M = (m x′ᵀx′ + xᵀDx)/2 + γ S²/4
H = M + λ z²/c
H′ = 2λ a e(e−v) − 2λ a(e−v)² − 2mζ x′ᵀx′
~~~

H includes mechanical and field energy. The power terms are source work rate, resistor heating and viscous dissipation. Derivatives use τ. Charge and mechanical state stay continuous at the switch. There is no additional switching energy.

The [browser solver](../src/port.mjs) splits any step that straddles the switch. Each substep solves for the velocity increment by Newton iteration and uses the average terminal potential for the current. The increment in τ is h.

~~~text
Δz = ha(e−v̄)                       v̄ = (v₀+v₁)/2
v₁ = [z₀+ha(e−v₀/2)] / (c₁+ha/2)
Δ(z²/c) = 2v̄ Δz − v₀v₁ Δc
Δc = Δxᵀ ∫ φ / [(1−q₀)(1−q₁)] ds
~~~

Multiply the final integral by λv₀v₁ for the electrical force. Taking the scalar product of the mechanical equation with the displacement increment cancels the Δc contribution to field energy. Source work is 2λeΔz, resistor heat is 2λha(e−v̄)² and mechanical dissipation uses the mean velocity. The solver tracks the residual at every substep. A small residual does not bound time or modal truncation errors.

## A grazing crossing

Select **Grazing crossing** at 14.431 V, 2192 ticks and drain divisor 2. Both endpoints can lie below the stop even though the beam crosses and returns inside the step. When midpoint velocity changes from positive to nonpositive, the browser recomputes the turn and bisects the ascending branch if needed. The reference implementation also checks resolved turning points on the DOP853 dense interpolant.

| Steps per period | Stop t/T₀ |
| ---: | ---: |
| 1024 | No stop detected, peak 0.7999990371 |
| 4096 | 0.5215230872 |
| 8192 | 0.5215099942 |
| Independent integration | 0.5215057655 |

Start at 1024 steps per period. If a detected turn reaches 0.799, a run without a stop peaks at or above 0.799, or a stop has velocity below 0.05, recompute all six paths at 4096 and 8192 steps. Mark the result unresolved when the two finer runs disagree on a stop, their stop times differ by over 0.0001 periods, or the remaining margin without a stop is below twice the change in peak. This is a numerical screen. Unresolved turns and additional modes may change a result.

The [independent program](../port/reference.py) uses analytic modes, 72-point quadrature and a terminal-voltage differential equation on each side of the switch. There are 12,400 uniform samples across 131 trajectories. The 119 same-order comparisons include 11,314 samples, 38 stops and 18 stops during discharge. Twelve additional runs use 8 and 12 modes. The default six paths split into the same two groups for 2, 4, 6, 8 and 12 modes. At divisor 2 the four- and twelve-mode reference stop times are about 0.429466 and 0.428854 periods.

Across 116 regular runs, doubling the resolution from 1024 to 2048 brought maximum absolute midpoint differences below 5.35×10⁻⁵ from 2.03×10⁻⁴. Maximum stop time differences fell below 1.08×10⁻⁶ from 4.30×10⁻⁶ periods. Three cases at 14.430, 14.431 and 14.432 V are checked separately after refinement. Results apply to these examples. The stop checks only the midpoint. Off-center contact, impact dynamics and device lifetime are outside the model. A four-period observation cannot establish long-term clearance.

## Replay and exports

~~~text
node tools/port.mjs --case late
node tools/port.mjs --case grazing --csv --sweep
node tools/port.mjs --case fast --count 6 --cursor 512
node tools/port.mjs --case bound --csv
node --test tests/port.test.mjs
node port/audit.mjs
python -B port/reference.py
~~~

Integer cursor positions count 1/1024-period ticks. Trace CSV merges the nominal samples with actual switch, peak and endpoint, combining coincident flags on one row. Velocity is measured against τ. Sweep CSV records scheduled and actual switch, endpoint energies, resolution and changes in classification. Missing events are blank. Reopening a project recomputes the paths from the saved settings and cursor.
