# 020 · PullInLab

[中文](README.md) · [Offline experiment](docs/index.html) · [Model notes in Chinese](docs/model.md)

**Why does a step reach the stop while a ramp to the same 4.967 V only travels 28% of the gap?**

Open `docs/index.html` in Microsoft Edge and select **EN**. The extracted offline package also contains `PullInLab.html` at the top level. Everything runs locally, including the solver. No server or package installation is needed to explore the lab.

## Try it

1. Choose **Step only**. Zoom into the first two periods and drag the time cursor. The step trips at 5.625 µs and reaches the stop at 8.461 µs. The four-period ramp reaches 28.25% of the gap at its peak during the 120 µs observation window.
2. Choose **False alarm** and switch to **Sensor**. With zero damping at 91% of static pull-in voltage, the plate crosses the capacitance threshold and returns. The digital alarm stays latched.
3. In section 03, increase persistence from three to four samples. Select **Replay miss** to see a trajectory that ends before a fourth high reading can arrive.

The fixed study has 31 bias settings, six damping ratios and two drive waveforms. Of 372 traces, 170 reach the stop. Raising persistence from three to four removes five false alarms and introduces 14 misses. These counts apply only to this grid and time window.

Use **Save JSON** to keep a setup and **Load JSON** to recompute it. The top export follows the current view. The two lower sections have separate CSV exports.

## Reproduce from source

Use Node.js 22 or later in the project root.

```sh
node --test
node tools/run.mjs examples/step.json
node tools/study.mjs
node tools/build.mjs --check
```

Append `--csv`, `--sensor` or `--branch` to the run command for motion, quantized readings or equilibrium branches. Run `node tools/build.mjs` after editing the source.

- [20 independent SciPy integrations](validation/reference.json) use physical coordinates and DOP853. Run `python -B validation/independent.py` with SciPy installed.
- [The sampled alarm](rtl/cap_trip.sv) accepts unsigned 13-bit codes, with 1024 representing the rest capacitance. A streak of 1–16 valid readings at or above 1536 sets the latch. Invalid cycles pause the streak.
- [Digital verification](validation/hardware.json) covers the RTL and the synthesized generic netlist, each over 920,273 clock cycles. With Icarus Verilog and Yosys on PATH, run `python -B validation/hardware.py` for induction checks, synthesis and trace replay.

**Scope.** This prototype uses an ideal voltage source, parallel plates, a linear spring and viscous damping. Integration ends at 80% travel or twelve periods. A trace that avoids the stop during this window gives no guarantee about later motion. All data are simulated. No mechanical contact, analog front end or FPGA board has been tested.
