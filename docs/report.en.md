# Export a chart and a standalone report

[中文](report.md) · [Lab](index.html?lang=en) · [CSV overlay](measurement.en.md) · [Verification](verification.en.md)

## Save a sampling decision

1. Open [section 04](index.html?lang=en#phaseLab), set the sampling phase and note the verdict and trip time.
2. Select **Report** at the top. Check the section number, chart and readings in the preview. Choose **Save PNG** for an illustration or **Save HTML report** for a standalone document you can print.
3. Close the dialog, move the phase by one step and export again. Compare the plots, readings and `readout.phase` in both files. Rename the downloads to distinguish phases within a section.
4. To rerun the experiment, also use **Project → Save project** and **Samples CSV** in section 04. The report retains displayed precision and cannot be loaded as a project.

## What the snapshot includes

All 46 sections support export. Opening the dialog freezes the preview. Section 01 pauses playback and uses the current plot and cursor. The exporter redraws curves, tiles, bars and registers at the current layout. The PNG includes selected readings and shortens long lines. HTML embeds the same PNG along with section readings, visible tables, relevant settings, UTC time, project format, guide path and limitations. Look up the guide within the source tree or offline package.

- The legend in section 02 distinguishes the four stop outcomes. The report also lists the individual grid decisions. In section 07 hatching marks settings above the false alarm cap, and a white dot marks the automatic choice.
- In section 34 only the initial samples and minute endpoints have circuit traces. The report identifies whether the selected block has a trace.
- If section 10 has no applicable discharge curve, the report retains the explanation. If an offline archive is still loading, reopen the report once the readings appear.

## Add a trace comparison in section 01

With the default step case, select **CSV overlay → Load synthetic data**. Close the overlay and open **Report** in section 01. In the HTML, `source` is `synthetic`, `matched` is 14 and `rmse` is about 0.005 µm. An imported CSV has `source` set to `file`. Errors use external minus simulated values over the overlap. The `excluded` field counts rows outside the simulation window. If there is no overlap, `rmse` is `null`.

The toolbar report shows the simulation plot with external summary statistics. Inside the CSV overlay dialog, select **Export overlay and report** to include both curves. The image reveals the input trace, so check it before sharing. Both exports omit the source filename and raw table. Verify the provenance of external files separately. Synthetic data checks units and algorithms. For individual residuals, export the [overlay CSV](measurement.en.md) as well.

## Verification

```sh
node --test tests/report.test.mjs
python -B validation/report_browser.py EDGE_EXE docs/index.html
```

Replace `EDGE_EXE` with the full path to Microsoft Edge's `msedge.exe`. The browser check also requires Python Playwright. It visits each section offline in Chinese at desktop width and in English at mobile width, checks the downloads and trace summaries, and opens the HTML again with JavaScript disabled. The report embeds no scripts, external resources or SVG.
