# How to check PullInLab results

[中文](verification.md) · [Open the lab](index.html?lang=en) · [Overview](../README.en.md)

Start with the result you want to check. The browser combines embedded data with local computation. Inspecting saved records, rerunning numerical solvers and simulating circuits require different tools.

## Review of 0.45.0

**Measurements.** EchoLoom (018) reconstructs an image from 324 measured steel waveforms. LaneScope (019) tests insertion loss fits on 17 measured paths. PullInLab uses [45 static voltage readings for nine beam lengths](beam.en.md). Synchronized measurements of motion, readout and cutoff remain outstanding. The [FPGA replay](fpga.en.md) does not route `cut_active` to an external pin.

**Verification depth.** [Section 31](tube.en.md) bounds motion between samples for specific drives. [Section 46](ratio.en.md) treats correct and incorrect addresses separately. A wrong address combined with four bit flips leads to a false acceptance in frame 15, outside the fixed-address guarantee. Software and circuit counts are listed separately below.

**Interaction and loading.** Each local entry page ran three times per viewport in a fresh offline context in Microsoft Edge 159.0.4402.78, with the order rotated. The table shows default document height and median navigation timing `loadEventEnd`. This timing measures when the load event finishes. It does not measure readiness for input. Both viewports ran on a desktop in CSS pixels.

| Project | Height at 1366 × 768 | Load end | Height at 390 × 844 | Load end |
|---|---:|---:|---:|---:|
| 018 | 1,246 px | 522 ms | 1,941 px | 487 ms |
| 019 | 999 px | 123 ms | 987 px | 76 ms |
| 020 | 36,327 px | 1,875 ms | 66,677 px | 1,850 ms |

PullInLab opens all sections by default. **Focus** reduces section 01 to 970 px on the desktop viewport. Going from 01 to 02 this way leaves the URL and browser history length unchanged. Use the arrow beside the section number to return. Save the project and notebook separately before closing. Both 018 and 019 export PNG images of the current view. PullInLab exports data but lacks direct plot export and an external waveform importer.

**Clean checkout.** [.gitattributes](../.gitattributes) preserves 16 Windows validation records byte for byte. Changing CRLF to LF in `validation/readout.json` breaks the threshold circuit evidence check. Run `node tools/check.mjs --package` from a fresh checkout to verify the archive and rebuild.

## With a browser

Open `docs/index.html` or the extracted `PullInLab.html` in Microsoft Edge and select **EN**. No server is required. Press **Ctrl + K** to find a section or choose **Model → Study routes** for a sequence.

| Question | What to try | Scope of the evidence |
|---|---|---|
| Can sample phase change a verdict with the drive fixed? | Press **Ctrl + K**, choose **Exercises**, open 04C and check at offsets 17, 10 and 9 | In the [notebook example](notebook.en.md) the final event is absent. A blank reading is different from zero lead |
| Can similar voltages imply different material parameters? | In [15](index.html?lang=en#beam), use bending and tension and hold out all readings at 240 µm | Five published static measurements per length across nine lengths. Prediction 11.156 V, held-out mean 11.370 V. [Source and fit](beam.en.md) |
| Does the default motion meet its speed bound? | Compare both sample orders in [31](index.html?lang=en#tubeLab), then inspect position intervals in 30 | [Interval enclosures](tube.en.md) cover continuous time over 6,144 ticks for each of two fixed drives. Measurement errors are outside the model |
| Does setting a delay guarantee it runs to completion? | In [34](index.html?lang=en#enduranceLab), open Shortest replay. Toggle only the actual cut requirement | The minimum rises from 280 to 792 ticks per run. This applies to the [16 jointly sampled blocks](endurance.en.md) |
| Can the first stop occur during discharge? | In [42](index.html?lang=en#portLab), compare switch and first stop times | Among [119 equal-order comparisons](port.en.md), 38 reach the midpoint stop and 18 do so during discharge |
| Does the same address guarantee apply if the ROM page changes? | In [46](index.html?lang=en#ratioLab), compare frame 15 with the wrong-page example | [Integer comparisons](ratio.en.md) separate fixed addresses, wrong addresses within one page and replacement of ROM contents. Admission is a model decision. Board protection requires separate testing |

## From source

Run commands in the directory containing `package.json`. Basic checks use Node.js 22 or newer. Packaging also needs Python 3. Routine checks use the archived data and leave the endurance logs intact. No npm installation or data download is required.

~~~sh
node tools/build.mjs --check
node tools/run-tests.mjs
node validation/prefix.mjs
node tools/check.mjs --package
~~~

The first command checks the generated page against source. The second runs the tests in the distribution manifest and checks that it covers the test files in `tests/`. The third recomputes four shortest plans and verifies their CSV and binary vectors. The last command checks the build, audits numerical and circuit records, runs the tests, creates a temporary package, runs tests on the extracted files, rebuilds the page and requires a byte-identical ZIP.

The [distribution manifest](../tools/distribution.txt) lists input files. The archive adds the top-level page, start instructions and `SHA256SUMS`. The checksum list omits itself. Checksums reveal discrepancies. Verifying the origin of the files is a separate step. The [package verifier](../tools/verify_package.py) compares the archive with trusted local source before executing extracted code in a temporary directory. Only run scripts from sources you trust.

## Separate reruns

- **Independent solvers.** The [reference program](../validation/independent.py) checks 20 initial trajectories in SI units. The [switched beam reference](../port/reference.py) integrates a separate terminal voltage equation. For a full interval rerun in [31](tube.en.md) use `node validation/tube-generate.mjs`. The routine audit recomputes the first 32 ticks and checks saved bounds. See each lab guide for resolution, mode counts and dependencies.
- **Endurance.** `node validation/stress.mjs` checks two archives, 840 minute records, checkpoints and 3,872 sampled blocks. Software comparisons cover 7,320,092,372,992 ticks. Circuit simulation covers 7,929,856 ticks per implementation. The runs overlapped and both resumed from minute ten, excluding about 361 seconds of downtime.
- **Circuit simulation.** With Icarus Verilog, vvp and Yosys on PATH, run `python -B stress/prefix.py` to synthesize and simulate the four short replays. Use `--iv-root` to stage a Windows installation or `--yosys` to set the executable. Replaying the longer sample set also needs the [C++ engine](../endurance/README.md). The [FPGA guide](fpga.en.md) covers placement and routing. There are no measurements from a physical board.
- **Browser.** The [Edge check](../validation/browser.py) requires Python Playwright and an explicit path to the Microsoft Edge executable. It checks both languages, 13 viewport widths, 230 exercises, projects and exports in an offline context. For a split run, append `docs/index.html base` and then `docs/index.html labs` after the executable argument in separate invocations. The stages must share the page, test script and browser version. Routine checks compare the [stored report](../validation/browser.json) with the page digest without launching a browser.
