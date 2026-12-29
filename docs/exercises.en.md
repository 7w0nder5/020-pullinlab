# Exercises

[English home](../README.en.md) · [中文](exercises.md) · [Open the lab](index.html?lang=en)

Press **Ctrl + K**, select **Exercises** and enter an ID or keywords. Use a topic filter to narrow the list. Press Enter to open the first result. The 230 exercises each load a reproducible setup. Search accepts English and Chinese together.

Open the [notebook](notebook.en.md) from **Project** or the exercise bar. Each exercise keeps its latest check. Save JSON before closing.

## Try 04C first

1. Open 04C. Keep parasitic capacitance at 25%, the filter at 100 kHz, persistence at four samples and offset at 17/32.
2. Read the trip and stop times from the plot. Multiply their difference in microseconds by 1000 to estimate the lead in nanoseconds. Plot labels are rounded. The calculation uses full time values.
3. Type your estimate and press Enter, or leave it blank and select **Check**. The initial lead is 4.18 ns.
4. Select offset 10 and check again. The lead becomes 140.90 ns. At offset 9 the high streak falls short of four samples. Lead is undefined because no alarm fires. Zero lead would mean the alarm and stop occurred together.
5. Save a project at offset 10. Reloading restores both 04C and the modified offset. Select **Reset exercise** to return to offset 17.

## Choose a route

| IDs | Experiment | Watch for |
| --- | --- | --- |
| 01A–01E | Vary rise time, frequency and gap | Normalized bias and applied volts |
| 02A–02C | Find the first stop in a row | Grid spacing limits threshold resolution |
| 03A–03C | Increase persistence and replay misses | False alarms and misses have different denominators |
| 04A–04D, 05A–05C | Step through offsets and find verdict switches | A single offset in 04 versus a whole path in 05 |
| 06A–06C, 07A–07D | Separate front-end effects and test a rule on held-out paths | The false-alarm constraint applies only to tuning data |
| 08A–08D | Change the temporal correlation of code errors | False-alarm probability in percent |
| 09A–09D, 10A–10D | Compare instant cuts, coasting and finite discharge | Scheduled command versus actual switch time |
| 11A–11D, 12A–12D | Apply two rules to one path and alter one sample | Signed time and code differences |
| 13A–13D | Filter by waveform or phase | Stops under A alone versus B alone |
| 14A–14D | Inspect both ends of the clock tolerance range | Zero-based byte indices, bad stops and missed starts |
| 15A–15D, 16A–16D | Recompute group means, hold out lengths and change one reading | Selection frequencies do not establish a probability law for material properties |
| 17A–17D, 18A–18D | Inspect two equilibria at one voltage and then refit | Fixed material parameters in 17 and new estimates in 18 |
| 19A–19D | Change coverage and error weights | Optimal efficiency versus the current plan |
| 20A–20D | Inspect the cut, first index and overflow | Physical edges start at 1 and accepted sample indices start at 0 |
| 21A–21D | Change source resistance and inspect both paths and input work | Distinguish return current from post-cut discharge |
| 22A–22E | Vary [switch delay](recovery.en.md) one tick at a time | Separate the shared limit, individual limits and pending commands |
| 23A–23F | Inspect [receiver pulses](link.en.md), error positions and a fresh header | Two types of pulses discard the byte |
| 24A–24F | Change a [record bit](faults.en.md) and compare ten delays | The first differing record can be unchanged |
| 25A–25F | Invert [charge-sharing](meter.en.md) readings and vary probe energy | The center of a reachable bin can lie above the peak |
| 26A–26F | Compare [probe loading](loading.en.md) with static calibration | An incomplete charge still stores energy |
| 27A–27F | Compare [one and two readings](dual.en.md) under a time budget | Count the gap between disjoint intervals in the worst span |
| 28A–28F | Check [decoder](decoder.en.md) bounds, timing and records | Intersect boundary indices before outward rounding |
| 29A–29F | Check [paired readings in motion](burst.en.md) and coverage | Separate motion during charging from travel between samples |
| 30A–30F | Tighten [position bounds](envelope.en.md) using a speed cap | Smoothing also incorporates future readings |
| 31A–31F | Compare [edge samples and interior speed peaks](tube.en.md) | Check tick and run maxima separately |
| 32A–32F | Inspect the two branches of the [online observer](observer.en.md) | Follow one edit until the next run |
| 33A–33F | Compare [one word and one flipped bit](diagnosis.en.md) | Separate detection, localization and a unique correction |
| 34A–34F | Replay [sampled endurance blocks](endurance.en.md) | Distinguish accepted samples and physical ticks |
| 35A–35F | Move the [electrode split](spectrum.en.md) | Compare even and odd modes and check the fundamental estimate |
| 36A–36F | Compare [beam motion after a step](ring.en.md) | Relate modal truncation to stop timing and dissipation |
| 37A–37F | Verify [beam energy bounds](barrier.en.md) | Interpret inconclusive tests and check millivolt limits |
| 38A–38F | Compare [material pairs](robust.en.md) | Locate limiting fits and ties at a shared travel bound |
| 39A–39F | Toggle bits in a [voltage lookup](guard.en.md) | Compare single, double, address and triple faults |
| 40A–40F | Edit [tag wiring](fold.en.md) | Check distance, wiring costs and combined faults |
| 41A–41F | Check [a pulse and discharge](pulse.en.md) | Read mechanical bounds, shunt effects and the last passing tick |
| 42A–42F | Explore [drain paths](port.en.md) | Distinguish switch, peak, first stop and losses |
| 43A–43F | Trace the [compressed pulse table](packed.en.md) | Recover prefix, decrement and response latency |
| 44A–44F | Trace the [pulse gate](gate.en.md) | Inspect rounding, switch margins and cancellation |
| 45A–45F | Find [timing differences](duration.en.md) | Recover individual requests by index |
| 46A–46F | Trace [integer products](ratio.en.md) | Inspect serial products and memory faults |

## Check a result and recover a project

**Check** computes the requested quantity with the current settings and shows the original reference alongside it. The comparison rounds your estimate to the exercise precision. Controls outside the question may leave its result unchanged. For example, section 02 reads a fixed scan. Atlas and UART exercises require local decompression of embedded data.

**Next** loads the settings used by the next question. **Restore project** recovers the settings and pins from before the exercise session, discarding any pins added during it. To keep your changes, select **Finish** and download the project. Closing the page, loading a file or opening a project link clears the undo history. Estimates and check messages stay out of the file.

## Reproduce offline

```powershell
node tools/lessons.mjs --list --language en
node tools/lessons.mjs --id 04C --language en
node tools/lessons.mjs --csv
node tools/lessons.mjs --check
```

These commands print the questions, an importable project JSON, all reference readings and the verification summary. CLI IDs are case sensitive. See the [catalog and measurements](../src/lessons.mjs) and [tests](../tests/lessons.test.mjs). The [Edge replay](../validation/browser.py) types the CLI readings into the page and verifies loaded parameters. Both entry points use the same numerical core. The topic guides describe independent physical checks.
