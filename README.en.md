# 020 · PullInLab

[中文](README.md) · [Offline experiment](docs/index.html) · [Verification guide](docs/verification.en.md) · [Model notes in Chinese](docs/model.md)

**Why does a step reach the stop while a ramp to the same 4.967 V only travels 28% of the gap?**

[Run the lab](https://7w0nder5.github.io/7w0nder5/labs/020-pullinlab.html#experiment) or open `docs/index.html` in Microsoft Edge and select **EN**. The offline package includes `PullInLab.html`. Explore when a MEMS plate reaches the stop, whether the readout can detect it in time and how stored energy moves the plate after cutoff. Sections 15–19 use published static measurements. Dynamic traces are simulated.

**Can UART keep up with a fixed sampling interval?** [Try the bandwidth lab](https://7w0nder5.github.io/7w0nder5/labs/020-uniform.html?lang=en). With an external 51.2 MHz clock, one design takes a 13-bit code every edge and reports the first alarm in each 512-word window. A second design sends 5,120 sweep results in 20,480 bytes and restores all 81,928 original bytes using the fixed experiment order. RTL and generic netlist tests show no overruns at nominal 6 Mbaud. No board test. [Implementation](fpga/uniform/README.en.md) · [Offline lab](docs/uniform.html?lang=en)

**Is 10 ns of margin enough?** Open the [clock and cutoff experiment](https://7w0nder5.github.io/7w0nder5/labs/020-rate.html?lang=en) and add 3 ns. For case 23248, scheduling cuts 10.053 ns of ideal margin to 2.675 ns. The extra latency crosses the original stop time. The [54 MHz replay](fpga/rate/README.en.md) advances 51.2 million model steps per second on average during a window. Spacing varies. No board test. [Offline view](docs/rate.html?lang=en)

**All 14 readings differ by 5 nm. What happens between them?** In section 01, choose **CSV overlay → Load synthetic data**. Sample RMSE is 5.00 nm. The two linear traces give a time RMSE of 7.53 nm over 8.125 µs. Set the maximum gap to 0.5 µs to exclude all 13 intervals while retaining the sample results. [Check the math](docs/measurement.en.md) or run `node tools/measurement.mjs examples/synthetic-displacement.csv`.

**Try exercise 04C.** Press **Ctrl + K**, choose **Exercises**, type **04C** and press Enter. Keep the offset at 17/32, enter 4.18 and select **Check**. The trip leads the stop by 4.18 ns. Change the offset to 10/32 and check again. The lead increases to 140.90 ns. Move one step left to 9/32 and the trip disappears. The last two settings differ by 19.53 ns. [See the notebook walkthrough](docs/notebook.en.md).

The lab starts with one section. Use the sidebar or press **/** or **Ctrl + K** to find a section or exercise. Step between sections with the arrows, or use browser Back and Forward to revisit recent sections. **Show all** opens the long view. On narrow screens select **Tune** for live readings and controls.

**Compare two runs.** In section 01, select **Set baseline** and adjust the drive voltage. Compare the two stop times and select **Restore** to return to the saved settings. Expand the chart using the corner icon and press Esc to return.

**Bring your own data.** In [CSV overlay](docs/measurement.en.md), choose the time and reading columns and their units. Compare the trace with the simulation and export residuals. The synthetic example adds a 5 nm bias. [Report](docs/report.en.md) exports a PNG or standalone HTML document for any section. Save projects, external data and the notebook separately.

![The device, response and settings in the first section](docs/overview.png)

## What can we say beyond the first four periods?

In [section 46](docs/index.html?lang=en#ratioLab), compare [two integer products](docs/ratio.en.md) and trace a missed fault. Compare frames 14 and 15 to see how the decision changes.

In [section 45](docs/index.html?lang=en#durationLab), compare rounding with the [direct duration bound](docs/duration.en.md). Select a bar to inspect an individual gate request.

In [section 44](docs/index.html?lang=en#gateLab), replay a [one-shot controller](docs/gate.en.md) and check how margins, rounding and cancellation affect high time.

In [section 43](docs/index.html?lang=en#packedLab), inspect the [compressed pulse table](docs/packed.en.md) one clock at a time. Compare widths 1024 and 1025 through a 16-bit port.

In [section 42](docs/index.html?lang=en#portLab), compare [six drain resistors](docs/port.en.md) from the same switch state. Track stop time, peak travel and heat losses.

In [section 41](docs/index.html?lang=en#pulseLab), check travel during [a single pulse and passive discharge](docs/pulse.en.md). Increase 14.761 V by 1 mV and shorten the pulse by one tick.

In [section 38](docs/index.html?lang=en#robustLab), compare [ten material pairs and a rectangle](docs/robust.en.md). Add 1 mV to 9.957 V and locate the first pair to lose its guarantee.

In [section 37](docs/index.html?lang=en#barrierLab), use an [energy bound for a continuous beam](docs/barrier.en.md) to rule out excessive travel while the solution exists. Apply 9.708 V to the 240 µm beam, add 1 mV and check the three margins.

In [section 36](docs/index.html?lang=en#ringLab), compare two [multimode beam transients](docs/ring.en.md) under the same voltage step. Switch from four to six even modes and check the stop decision and energy balance.

In [section 35](docs/index.html?lang=en#spectrumLab), calculate [four vibration modes and their capacitance sensitivities](docs/spectrum.en.md). Move the electrode split to reject the first mode while detecting the second. Check how the fundamental softens at pull-in.

## How can we check the trip controller and the observer?

In [section 39](docs/index.html?lang=en#guardLab), [flip bits in a stored voltage limit](docs/guard.en.md). Select frame 5 to see how 9,957 mV becomes 9,959 mV.

In [section 40](docs/index.html?lang=en#foldLab), [mix voltage bits into the address tag](docs/fold.en.md). Compare false passes at matched and different addresses, then disconnect individual taps.

In [section 34](docs/index.html?lang=en#enduranceLab), replay any completed block from the nine-hour main or five-hour control run. Offset 2 shows why the outputs diverge at tick 3 yet cut together at tick 513. Open **Shortest replay** to see why 280 ticks cover every counter yet never reach the cut after a 511-tick delay. See the [two-run guide](docs/endurance.en.md) for sampling limits, lower bounds and replay commands.

In [section 33](docs/index.html?lang=en#diagnosisLab), changing reading 132 to 989 causes a conflict two readings later. All three [one-bit repairs](docs/diagnosis.en.md) restore consistency. Only one restores the original input.

In [section 32](docs/index.html?lang=en#observerLab), record 786 falls in a gap. Try individual readings and compare the [online position observer](docs/observer.en.md) with the serial replay and the effect of one edit.

In [section 31](docs/index.html?lang=en#tubeLab), set the cap to 408.3034000 ppm per tick. All 6145 integer samples pass, yet the speed exceeds the cap inside tick 2082. [Continuous-time checks](docs/tube.en.md) show how to reproduce the time and magnitude of this peak.

In [section 30](docs/index.html?lang=en#envelopeLab), select **Low cap 300**. Every isolated pair covers the actual endpoint. Check the history and a conflict appears at frame 65. [Speed limits and position sets](docs/envelope.en.md) explains how later readings constrain earlier positions.

## One reading or two in 32 ticks?

In [section 29](docs/index.html?lang=en#burstLab), choose **Four-period ramp**. Frame 65 returns a span of about 0.31 nm, yet the true position lies 10.49 nm above it. Try the long pulse first and compare the [two orders in motion](docs/burst.en.md).

In [section 28](docs/index.html?lang=en#decoderLab), enter 711 and 1808. Both readings are possible individually, yet they share no position. See how the [fixed-point decoder](docs/decoder.en.md) avoids 14 false accepts. Add five stalls and inspect the handshake and stream.

In [section 27](docs/index.html?lang=en#dualLab), allow ±1 code per reading. The best single charge leaves a worst span of 31.617 nm in the default circuit. One and 29 ticks with a reset after each reduce it to 9.792 nm. Choose **Single wins** to reverse the result. [Joint inversion](docs/dual.en.md) explains the full-stroke bounds and energy comparison.

## Can measurement change the outcome?

In [section 26](docs/index.html?lang=en#loadingLab), select **Probe-induced**. A plate that peaked at 42.597% travel reaches the stop at 11.2231 µs when the sense electrode is connected. The last complete reading is 70 codes below the fixed-position value. See [mechanical work, stored energy and an independent voltage solution](docs/loading.en.md).

## How can two positions both give 1109?

Open [section 25](docs/index.html?lang=en#meterLab) and choose each orange interval. Travel changes from 30% to 66.9% of the gap while the code stays at 1109. Shorten charging to two ticks and inspect the slope. [Charge sharing and inversion](docs/meter.en.md) covers the independent check across 3,906 circuits.

## Can a wrong sample count pass the checks?

In [section 24](docs/index.html?lang=en#faultLab), change the first sample count from 15 to 14. Inspect the second record, then apply the same edit to all ten. Across 655,360 individual bit flips, the [group checker](docs/faults.en.md) caught all 23,420 changes accepted by the parser. A common change can still pass.

## When does the receiver notice a dropped byte?

In [section 23](docs/index.html?lang=en#linkLab), compare **Dropped byte** with **Bad stop**. Check the accepted byte count before and after each error. The [receiver guide](docs/link.en.md) explains why the parser reports position 23 after 24 accepted bytes and what it needs to regain sync.

## How can a one-tick shift move the trip by 31 ticks?

Open [section 22](docs/index.html?lang=en#recovery) and select **8-tick source**. Phase 17 reads 1503, one code short. Phase 18 reads 1507 on the next tick and trips immediately. Check the [switch deadlines](docs/recovery.en.md) as you move the delay from 25 to 26.

## Why does a cut at the same instant give two outcomes?

In [section 21](docs/index.html?lang=en#supply), choose **Residual stop**, then **Stop avoided**. Both trip at 6.250 µs and switch at 6.875 µs. Doubling source resistance reduces speed at the cut from 0.5067 to 0.3019 m/s. Check the [energy balance of the driven and discharging plate](docs/supply.en.md) and try **Return current**.

## How much time remains after a trip?

Press **Ctrl + K**, choose **Exercises**, type **04C** and press Enter. Estimate the lead and select **Check**. Change the offset from 17 to 9 and check again. If the alarm never fires, there is no lead time to measure. Then open **09A** to see why the plate can still move after switch-off. These two exercises use different bias and damping settings.

Select **Model → Study routes** to explore 46 sections through eight questions. Resume the first unchecked exercise along a route or in a single section.

Open the [lab notebook](docs/notebook.en.md) from **Project** or the exercise bar to revisit checked readings. Save JSON before closing and load it to recompute each entry.

The [230 exercises](docs/exercises.en.md) span all 46 sections. Change a parameter, check the new reading and restore the original project, or save the modified exercise as a project.

## Why does edge 4 cut the drive while sampling is paused?

In [section 20](docs/index.html?lang=en#proofLab), select **First trip** and replace that edge with **Pause**. Compare the production and faulty cut outputs. Select **Sample 257** to inspect overflow. See the [formal argument and replay checks](docs/witness.en.md).

![Production and delayed outputs](docs/witness.en.png)

## Where would you spend nine measurements?

Check the held errors after refitting in [section 18](docs/index.html?lang=en#refit). Require five or more beam lengths in [section 19](docs/index.html?lang=en#allocation). Switch the error model and compare one reading per length with both optimal allocations. See the [scoring rule and independent checks](docs/refit.en.md).

![Allocating nine measurements](docs/allocation.en.png)

## Can one voltage support two beam shapes?

In [section 17](docs/index.html?lang=en#flex), select **After**. At 10.828800 V a midpoint displacement of 54% of the gap is unstable, while 42.840% is stable. Change the number of shape terms and see the [stability and collocation check](docs/flex.en.md).

![Two equilibria at a common voltage](docs/flex.en.png)

## How can similar voltages imply such different elastic moduli?

In [section 15](docs/index.html?lang=en#beam), hold out the five readings at 240 µm. Compare **Bending + tension** and **With stretching**. In [section 16](docs/index.html?lang=en#repeats), select **Minimum E** and replace the 220 µm reading with 12.32 V. The [beam guide](docs/beam.en.md) gives the model and reproduction steps. Measurements from [Chuang, Hu and Chang, 2012, Tables 5–7](https://www.mdpi.com/1424-8220/12/12/17094) were transcribed and converted to integer units under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

## Can a good data byte be followed by a missed start?

In [section 14](docs/index.html?lang=en#uart), select **Slow bound** and then **1 ppm slower**. The eight data bits of byte 129 still give 0x60, but the receiver sees a low stop bit. Select **Next byte** to inspect the missed start. The [serial replay guide](docs/uart.en.md) derives the clock bounds and explains how to reproduce the results.

## When does a different policy add stops?

Open [section 13](docs/index.html?lang=en#atlas) and compare the default cell with the bottom right. Replacing four codes of at least 1504 with one of at least 1696 yields 10,991 fewer stops at the default settings. At 1.25 µs for both delay and discharge time constant it adds a net 313,987. Each cell compares 8,388,608 pairs. Choose **Added** or **Avoided** to replay an example. See the [full grid and independent checks](docs/atlas.en.md).

## Can one sample change the outcome?

In [section 12](docs/index.html?lang=en#sensitivity), choose **+1 avoids a stop**. Raising clock 21 from 1695 to 1696 prevents a stop. At the next phase, lowering the same clock by three causes one. The [single-sample experiment](docs/sensitivity.en.md) explains how to find the minimum change and why some trip changes leave the switch untouched.

In [section 11](docs/index.html?lang=en#comparison), choose **#23248 · Ramp** and select phases 13, 14 and 15. Both policies reach the stop, then only B does, then neither does. Inspect clock 21 at phase 14. Code 1695 completes A’s four readings above 1504, but leaves B one code below 1696. B switches one sample later.

Choose **#9 · Step** to reverse the trip order at phase 0. Replay any of 262,144 paths across 32 phases, four rules, four delays and four discharge settings. See the [ID mapping and sample table](docs/comparison.en.md). Use `/` or **Ctrl + K** to search, then select with arrow keys and press Enter.

## How much charge remains after switch-off?

Press **Alt + 0** to open [section 10](docs/index.html?lang=en#discharge) and choose **Load stored-charge example**. With immediate voltage removal the plate travels 66.04% of the gap. With a 14.118 MΩ discharge resistor it reaches the stop at 8.5475 µs with 1.5306 V still across the plates. Move the cursor to compare stored energy and losses.

Among 3,228 stops avoided under an ideal cut, 941 return with this load. The [circuit and energy calculation](docs/discharge.en.md) covers 24 settings. The [controller](rtl/cutoff_controller.sv) counts physical clock edges from the first trip. Its digital output excludes analog switch transients.

## Does an early trip prevent a stop?

Open [section 09](docs/index.html?lang=en#cutoff) and choose **Load inertia example**. The first trip occurs at 6.3086 µs. Voltage drops to zero at 6.9336 µs, when the plate has traveled 69.37% of the initial gap. Momentum still carries it to the stop at 7.6960 µs. Reduce the delay to zero and the peak falls to 62.13%. Raise it to 1.25 µs and the stop precedes the command.

With a threshold of 1504 and N = 1, 3,868 of 4,512 trips on stop traces give at least 0.625 µs of warning. When switching takes that long, 640 of those 3,868 sequences still reach the stop after the cut. See the [equations and ten-delay study](docs/cutoff.en.md).

## Can temporal correlation reverse the effect of noise?

In [section 08](docs/index.html?lang=en#noise), choose 1504 / N 1 and **Load largest contrast for this rule**. The false-alarm probability falls from 98.55% with fresh errors to 35.66% with a fixed offset. Choose 1536 / N 4 and load its example. It rises from 6.75% to 40.31%. Both traces avoid the stop, with an error range of ±64 codes in each case.

The [two-clock example](docs/noise.en.md) shows why a fresh draw can help a single sample cross while a fixed positive error can sustain a streak. These extremes were selected from the simulation grid. The curves describe the assumed discrete error process.

## What happens after tuning to zero false alarms?

Open [section 07](docs/index.html?lang=en#design) and choose **Replay zero-cap exception**. With both effects, a zero false-alarm cap on 372 tuning traces selects threshold 1696 and N = 1. One of the 310 held-out traces trips falsely at all 32 offsets. At offset zero it trips at 9.375 µs and never reaches the stop during observation.

[Design method and replication](docs/design.en.md) · [Programmable RTL](rtl/threshold_trip.sv) · [Independent evidence](validation/design-reference.json)

The programmable alarm captures a 13-bit threshold and persistence N when armed. It emits a single-cycle pulse on first trip and retains the valid-sample index. Run `python -B validation/threshold.py` with Yosys and Icarus Verilog. The [recorded verification](validation/threshold.json) includes two proof obligations, 872,352 cycles each on RTL and generic netlist, and 826,199 cycles against the original alarm at code 1536. All three runs had zero mismatches. Inputs are synthetic vectors and simulated readouts.

## A 19.53 ns shift changes the verdict

Open [section 04](docs/index.html#phaseLab) and select **Load close call**. A step reaches the stop at 8.4612 µs. At offset 9/32 the eleventh code is 1535, one below threshold. Only three high readings follow. At 10/32 the eleventh code is 1538 and the fourth consecutive high arrives at 8.3203 µs. At 18/32 the fourteenth clock would arrive after the stop.

With [25% parasitic capacitance and a cutoff at the natural frequency](examples/readout.json) only eight of 32 offsets trip. Bypassing either effect restores all 32 in this case. Section 05 replays the fixed ideal grid. At four consecutive highs, 38 of 372 traces change verdict with phase, including 33 that hit the stop. These are grid counts, not device failure probabilities.

## Which trips disappear when the front end changes?

[View the four front ends side by side](docs/index.html?lang=en#paired)

In [section 06](docs/index.html#paired), set N to 4, choose **Both effects** and select **New miss**. The first case is an undamped step at 94% of static pull-in voltage, sampled at offset 10/32. The plate reaches the stop at 8.9399 µs. Capacitance alone trips at 7.0703 µs and filtering alone at 8.3203 µs. With both effects present, the streak ends short of four. Select any reading to inspect that sequence in 04.

| Front end | False alarms / 6,464 | Misses / 5,440 | Stops also detected by ideal | Mean delay on shared detections |
| --- | ---: | ---: | ---: | ---: |
| Ideal | 768 | 502 | 4,938 | 0 µs |
| 25% extra capacitance | 224 | 1,193 | 4,247 | 1.009 µs |
| 100 kHz low pass | 554 | 2,452 | 2,988 | 1.375 µs |
| Both | 160 | 3,936 | 1,504 | 3.041 µs |

Of 11,904 paired trace and phase settings, the combined front end suppresses 608 false alarms and loses 3,434 true detections. Each row uses a different subset for delay. The 32 phases of each trace are correlated. The [archive](validation/paired.json) preserves first trips for all 16 persistence values. The downloadable table leaves missing times blank.

## Try it

1. Choose **Step only**. Zoom into the first two periods and drag the time cursor. The step trips at 5.625 µs and reaches the stop at 8.461 µs. The four-period ramp reaches 28.25% of the gap at its peak during the 120 µs observation window.
2. Choose **False alarm** and switch to **Sensor**. With zero damping at 91% of static pull-in voltage, the plate crosses the capacitance threshold and returns. The digital alarm stays latched.
3. In section 03, increase persistence from three to four samples. Select **Replay miss** to see a trajectory that ends before a fourth high reading can arrive.

The fixed study has 31 bias settings, six damping ratios and two drive waveforms. Of 372 traces, 170 reach the stop. Raising persistence from three to four removes five false alarms and introduces 14 misses. These counts apply only to this grid and time window.

Use **Save JSON** for the original eight parameters or **Save readout JSON** in 04 for the full clock, drive and analog setup. **Load JSON** handles both formats. Legacy inputs restore ideal step readout at phase zero. The top export follows the view in 01. Sections 02–06 have separate CSV exports.

## Reproduce from source

Filter the directory by Device, Readout, Switching, Beams or Logic. A search matches all the words you enter, in either language. **Alt + 1–9** opens sections 01–09 and **Alt + 0** opens 10. Outside form fields, **Shift + PageUp** goes back one section. Use the arrow keys on the grid, phase cells and design map.

**＋ Pin** keeps up to eight readouts from 04 for comparison. In Focus on narrow screens, use **Project → Pin section 04**. Open **Project** to replay a pin, download the session or generate a link. On disk, append the generated `#` fragment to the address of a copy of the same version. A project restores the selected section, Focus mode, language, chart, cursor, lab settings and pins. Earlier files open in the full page view.

Use Node.js 22 or later in the project root.

```sh
node tools/run-tests.mjs
node tools/run.mjs examples/step.json
node tools/study.mjs
node tools/phases.mjs --check
node tools/paired.mjs --check
node tools/paired.mjs --csv 4
node tools/design.mjs --check
node tools/design.mjs --csv 3 0.625 5
node tools/noise.mjs --check
node tools/noise.mjs --example 0 --csv
node tools/cutoff.mjs --check --refine
node tools/cutoff.mjs --rule 0 --delay 32 --example coastHit --csv
node tools/discharge.mjs --check --refine
node tools/discharge.mjs --rc 32 --shunt 25 --example lost --csv
node tools/population.mjs --id 171
node tools/comparison.mjs --id 23248 --phase 14 --csv
node tools/run.mjs examples/readout.json --phases
node tools/run.mjs examples/readout.json --clocks
node tools/build.mjs --check
node tools/check.mjs --package
```

Append `--csv`, `--sensor` or `--branch` to the run command for motion, quantized readings or equilibrium branches. Run `node tools/build.mjs` after editing the source.

- [20 independent SciPy integrations](validation/reference.json) use physical coordinates and DOP853. Run `python -B validation/independent.py` with SciPy installed.
- [Full four-front reference](validation/paired-reference.json) is recomputed with `python -B validation/paired.py`. Run `node validation/audit.mjs` to compare per-trace code and first-trip digests, all persistence summaries, the package list and local links without SciPy.
- The combined check with `--package` requires Python 3. It runs the tests from an extracted archive and verifies byte-identical HTML and ZIP rebuilds in a temporary folder. Use `python -B tools/package.py` to keep a copy under `out/`.
- [Readout validation](validation/readout.json) solves the filter separately in SI time. All 57,830 codes from 640 sequences matched. Run `python -B validation/readout.py`. After the hardware run, `python -B validation/rtl.py --readout --netlist out/trip_netlist.v` checks [77,771 cycles](validation/readout-rtl.json) for each implementation.
- [The sampled alarm](rtl/cap_trip.sv) accepts unsigned 13-bit codes, with 1024 representing the rest capacitance. A streak of 1–16 valid readings at or above 1536 sets the latch. Invalid cycles pause the streak.
- [Digital verification](validation/hardware.json) covers the RTL and the synthesized generic netlist, each over 920,273 clock cycles. With Icarus Verilog and Yosys on PATH, run `python -B validation/hardware.py` for induction checks, synthesis and trace replay.

- The original [offline FPGA replay](docs/fpga.en.md) compares 5,120 UART frames in both RTL and a generic netlist and includes three placement and routing reports for a 12 MHz replay clock.

**Scope.** The dynamic example uses an ideal voltage source during drive, parallel plates, a linear spring and viscous damping. Section 10 adds a discharge resistor and shunt capacitance after switching. Integration ends at 80% travel or twelve periods. A trace that avoids the stop during this window gives no guarantee about later motion. Sections 15 and 16 use published static measurements on separate beams. No mechanical contact, analog front end or FPGA board has been tested in this project.
