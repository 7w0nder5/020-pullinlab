# Overlay an external waveform

[Section 01](index.html?lang=en#experiment) · [中文](measurement.md) · [Synthetic sample](../examples/synthetic-displacement.csv) · [Verification guide](verification.en.md)

Below the chart, select **Export overlay and report** to save both traces as a [PNG or standalone HTML](report.en.md). Restoring another project closes the old dialog. Reopen it to calculate the residuals for the new settings.

## Check the units and sign with a 5 nm bias

1. Start in section 01 with **Step only**. Open **CSV overlay** and choose **Load synthetic data**. The sample uses every eighth displayed point of the default simulated step. It adds 5 nm to each displacement and rounds to nine decimal places in micrometres. Use it to check the import and error calculations.
2. Leave **Step** selected with zero time shift. All 14 points fall inside the simulation window. The bias, mean absolute error (MAE) and root mean square error (RMSE) are each about **0.005 µm**. The solid teal line shows the current model. The dashed orange line joins the input points. Click the chart or move the slider to inspect a source line and its values.
3. Enter 500 µs in **Time shift** and choose **Apply and compare**. All input times now fall outside the window. The error fields show dashes. Download the residual CSV and check that the model and error fields are blank. Restore zero shift and apply again.
4. Close the dialog and change the drive level. Reopen **CSV overlay** to compare the same input with the updated section 01 model. Choose **Remove** to clear the input.

## Import a CSV file

Use UTF-8 with an optional BOM, comma separators, and LF or CRLF line endings. Each line holds one record. Double quotes may enclose a field containing commas. Double embedded quotes to escape them. The file limit is 2 MiB and 50,000 data rows. Use 2 to 32 distinct nonempty headers, up to 128 UTF-16 code units each, without leading or trailing spaces. Every row must have the same width. Blank lines, control characters and multiline fields are invalid.

- The two-column header `time_us,displacement_um` sets the units to microseconds and micrometres. A full section 01 **Travel** CSV also loads directly. Select `step` or `ramp` to filter its rows. Reusing the same drive and settings should give zero displacement error.
- For any other header, select both columns and their units explicitly. For instance, choose ns for time and nm for displacement, then **Apply and compare**. Time can be in s, ms, µs or ns. Use m, µm or nm for displacement, F, pF or fF for device capacitance, and x/g or % g for travel ratio. Readings are converted to µm, fF or a dimensionless ratio. Check the unit whenever changing the selected signal.
- Both selected fields must contain finite decimal numbers. Scientific notation is accepted. Each selected trace needs at least two points. The time shift is added after converting times to µs. During conversion or shifting, up to 1,024 significant decimal digits of the CSV timestamp are retained until the final rounding to double precision. The gap test uses the decimal representations of mapped times and includes equality. Both shifted times and the shift must be within ±10⁹ µs. Times must strictly increase and can start below zero. Converted readings are limited to ±10¹². Error line numbers count the header as line 1.
- A failed import preserves the last applied data. Choose **Discard changes** to restore that mapping and its results. Closing discards pending edits. Raw waveforms stay in this tab, outside project JSON, notebooks and replay links. Switching projects compares the same input against the new model. Remove old data before changing specimens. Save the original file, mappings, units, time shift and project separately before reloading or closing the page.

## What happens between samples

The synthetic trace adds 5 nm every 0.625 µs. Its sample RMSE is 5 nm. The simulated plate accelerates between readings. A straight line joining the sparse inputs differs from the denser reference by 20.777 nm at 7.8125 µs. Time RMSE is 7.533 nm. The peak belongs to the interpolants. Establishing a physical peak would require additional observations.

Split the two linear traces at every knot of either trace. On a segment of length h with endpoint errors a and b, the signed integral is h(a+b)/2 and the squared integral is h(a²+ab+b²)/3. For opposite signs, the integral of the absolute error is the sum of two triangles, h(a²+b²)/(2(|a|+|b|)). Otherwise use a trapezoid. Divide each sum by covered time and take the square root for RMS. A separate two-point Gaussian quadrature test checks the result.

Both input endpoints must lie inside the model window. **Max gap** defaults to unlimited. At 0.5 µs all 13 intervals are skipped, the trace breaks and duration metrics become unavailable while sample metrics remain. At 0.625 µs the example covers 8.125 µs out of 8.4612 µs, or 96.03% of the model window. Choose the limit with acquisition bandwidth and dropped records in mind.

```sh
node tools/measurement.mjs examples/synthetic-displacement.csv
node tools/measurement.mjs examples/synthetic-displacement.csv --max-gap-us 0.5
node tools/measurement.mjs examples/synthetic-displacement.csv --csv
```

Use `--config` for a section 01 device JSON file. For custom headers supply `--mapping` with a JSON file such as `{"timeColumn":0,"valueColumn":1,"timeUnit":"us","valueUnit":"um","drive":"step","offsetUs":0}`. Column indices start at zero. JSON includes duration metrics. The CSV export preserves source rows. Inspect `excluded`, `coverage` and `skippedGaps` when a simulation hits its stop early.

## What the point comparison covers

The [section 01 model](../src/lab.mjs) supplies displacement, travel ratio or ideal device capacitance. Linear interpolation between adjacent output points gives the reference at each input time. Only points from time zero through the first stop or observation end are compared. Each point has equal weight regardless of sampling interval. Error equals input minus simulation. Bias is the signed mean. MAE averages absolute errors. RMSE is the square root of the mean squared error. The cursor starts at the first largest absolute error, or the first record if there is no overlap. The chart retains endpoints and extrema in each pixel column for dense inputs. Calculations and exports use all selected rows.

**Download residual CSV** writes the source line number, drive, time shift, shifted time, input, simulation, error and match flag. Out-of-window rows retain the input and set `matched` to 0. The export excludes the original headers and file name.

The tool cannot verify calibration, provenance or trigger synchronization. The reference capacitance excludes section 04 parasitics and filtering. Record your calibration, sign convention and trigger reference separately. Run `node --test tests/measurement.test.mjs` for numerical and input validation tests.

With Python Playwright installed, run `python -B validation/measurement_browser.py <full path to msedge.exe>`. The check uses an isolated offline browser to test two languages, two viewport widths, column selection, invalid inputs and both exported drives. An optional second argument selects the extracted `PullInLab.html`.
