# 20 · Checking switch timing one edge at a time

[中文](witness.md) · [Open the waveform](index.html?lang=en#proofLab) · [Formal checks](../proof/README.md) · [Production controller](../rtl/cutoff_controller.sv)

## Spot a delay fault in four edges

Choose **D = 1**. Edge 1 resets the frame. Edge 2 arms the controller. Edge 3 accepts code 1 at threshold 1. On edge 4 valid is low and the first-trip pulse clears, but the alarm stays latched. The delay counts physical clocks and the cut is due now. The orange faulty output stays low for one extra edge.

![The production output cuts on edge 4 while the faulty output remains low](witness.en.png)

Select **First trip**, then **Pause**. Edge 3 no longer accepts a sample. Both the alarm and the cut disappear. Gray dashes mark the original levels. Select **Restore trace** and **D = 511**. Jump from first trip to first cut, from edge 3 to 514. Replacing edge 89 with **Arm** cancels the pending cut along with the rest of the previous frame.

## Six witnesses

| Trace | Original edges | Observation | Runs including edits |
|---|---:|---|---:|
| Priority | 3 | Reset and arm priority, sample pause, captured configuration | 11 |
| D = 0 | 4 | Immediate cut and output latches | 16 |
| D = 1 | 4 | Cut during sampling pause | 16 |
| D = 511 | 514 | Maximum delay | 2,566 |
| Index 255 | 258 | Accepted sample 256 trips the alarm | 1,286 |
| Sample 257 | 259 | Counter saturation and overflow | 1,291 |

Physical edges start at 1. Hardware sample indices start at 0. Accepted sample 256 has index 255 without overflow. The next accepted sample sets overflow. The hardware count saturates at 256 and later indices remain at 255. The page separately counts all accepted samples in the frame.

The first reset stays fixed. Replace any later input with a pause, valid high code 8191, valid low code 0, arm or reset. Configuration pins retain their original values. A pause clears both controls and valid. Arm and reset assert only the requested control and clear valid. Both code substitutions clear the controls and assert valid. A new edit replaces any earlier edit. A substitution identical to the original input still counts as a separate run.

## Proof and replay

Under synchronous two-state semantics, the [proof script](../proof/prove.ys) checks that reset establishes the relation, the relation is inductive, all explicit properties hold after one step from a related state, and the explicit properties hold over a depth-three reset check. Thresholds range from 0 to 8191, streak lengths from 1 to 16 and delays from 0 to 511. Inputs may change every cycle. The reset and arm rules determine the captured values.

The [reference](../proof/full_parameter_formal.sv) uses a 16-bit comparison history for the streak and a 10-bit modulo-1024 clock with an absolute deadline. A scheduled delay lasts at most 511 clocks, less than one complete wrap. The production controller uses a countdown. Six SAT witnesses demonstrate reachability for eleven transition classes.

The [report](../validation/proof.json) and [compressed evidence](../validation/proof.gz) retain Yosys VCDs, stimuli, expected outputs and RTL replay logs. The gzip payload is a JSON object mapping file names to original text including line endings. Each edge takes inputs from one snapshot and outputs from the next. A trailing time marker with no value changes is excluded. All 1,042 original edges match the production RTL.

Icarus Verilog runs the production controller alongside the [faulty version](../proof/cutoff_controller_mutant.sv) for all substitutions. The fault extends every nonzero delay by one clock and leaves zero delay unchanged. The [replay report](../validation/witness-edits.json) covers 5,186 runs and 1,985,242 edges. All six production outputs and the faulty cut bit agree with the page model. Within the observed windows 1,544 runs reveal the fault, seven from D = 1 and 1,537 from D = 511. A short trace with no difference cannot establish equivalence.

The [packed RTL replay](../validation/witness-rtl.gz) expands to five hexadecimal characters and LF per edge. Bits 17–13 encode the run length, 12 the alarm, 11 the first pulse, 10–3 the first index, 2 overflow, 1 the production cut and 0 the faulty cut. Each group in table order starts with the original case. Edited runs follow in edge order, then pause, high, low, arm and reset.

## Reproduction

~~~sh
node tools/proof-files.mjs
node tools/witness.mjs --trace delay1 --edge 4
node tools/witness.mjs --trace delay511 --editEdge 89 --action arm --edge 90
node tools/witness.mjs --trace overflow257 --editEdge 259 --action high --csv
node validation/witness-edits.mjs --offline
node --test tests/witness.test.mjs
python -B proof/run.py
python -B validation/witness_edits.py
~~~

The first six commands use Node.js. The last two need Python and Icarus Verilog. Full formal checks additionally require Yosys. See the [tool path options](../proof/README.md). The edit runner also accepts `--iv-root`. Proof regeneration writes to `out/proof/`. The edit runner reads the archived witnesses and writes temporary outputs under `out/witness/`. These checks exclude metastability, clock domain crossings, analog switching, routed timing, power and physical hardware.
