# Lab notebook

[Open the lab](index.html?lang=en) · [中文](notebook.md) · [Exercise catalog](exercises.en.md)

![Estimates and checked values, including an absent event](notebook.png)

## Why does a reading disappear?

1. Open the lab in Microsoft Edge. Press **Ctrl + K**, choose **Exercises**, type **04C** and press Enter. At offset 17/32, enter 4.18 and select **Check**. Open **Notebook** in the exercise bar to see a match.
2. Close the notebook. Change the offset to 10/32 and enter 4.18 again. The lead is now 140.90 ns. The entry changes to **Different**. Each exercise keeps only its latest check. Download JSON first if you want to keep an earlier reading.
3. At 9/32 there is no trip. Enter 0 and check. The notebook shows **No event**. Zero is the estimate, while the reading is empty. A zero lead would mean a simultaneous trip and stop.
4. Try **46B**, enter 41 and check. Open **Notebook**, select **No event** and choose 04C. The offset returns to 9/32. Check again to compute the reading from the restored parameters. **Restore project** returns to the settings and pins from before this exercise session. The notebook still holds the checks.

You can also open the notebook from **Project**. Progress counts distinct checked exercises including absent events and blank estimates. **Next unchecked** selects the first exercise in catalog order without an entry. Both downloads include all entries regardless of the active filter.

## Follow one question

Open **Model → Study routes**. The menu starts on the route containing the current section. Click a section name to keep your settings or a right-hand exercise ID to load that section’s first unchecked exercise. The dark button finds the first unchecked exercise along the entire route. The exercise bar continues in catalog order.

![Route eight after checking 46A, with separate actions for the whole route and section 46](routes.png)

If you check only 46A, the route shows 1 / 36. The next exercise in section 46 is 46B. The route starts at 39A. After import, rollback or another check, reopen the guide to see progress from the current notebook. Restoring the original project keeps notebook entries.

| Question | Sections in order |
|---|---|
| Can a stop go undetected? | 01 → 02 → 03 → 04 → 05 → 06 → 07 → 08 |
| Time left after a trip? | 09 → 10 → 21 → 22 → 11 → 12 → 13 |
| Is the trip record reliable? | 14 → 23 → 24 → 20 → 34 |
| Do repeated tests agree? | 15 → 16 → 18 → 19 → 38 |
| One code, one position? | 25 → 26 → 27 → 28 |
| Between two readings? | 29 → 30 → 31 → 32 → 33 |
| A stop after switch-off? | 17 → 35 → 36 → 37 → 41 → 42 |
| Can the gate let a fault pass? | 39 → 40 → 43 → 44 → 45 → 46 |

The `--routes` option verifies the entire notebook, then prints the exercise total, checked count and next exercise for every route and section. The value of `next` is `null` when all exercises have entries.

## Save and restore

Entries stay in page memory. Select **Save JSON** before reloading or closing. The file contains the full project settings, pins, estimate, reading and outcome at each latest check. Review this content before sharing. A standalone project or replay link omits the notebook.

**Load and verify** reads local files up to 8 MiB using `PullInLab-notebook/1` with `PullInLab/41` projects. All exercise IDs, settings, outcomes and readings are checked. A single invalid entry cancels the entire import. Imported values replace matching IDs and other entries stay intact. Close the dialog to cancel a running verification. Use **Undo merge** before the next check or import to recover the previous entries.

Replay checks consistency between parameters and readings. If both change consistently, it cannot establish authorship or timing. Estimates are rounded to the exercise precision for comparison. In **Readings CSV**, reading holds the current result, original the initial value and guess the estimate. The outcomes blank and missing distinguish an empty estimate from an absent event.

## Verify from the command line

Run these commands in the extracted source directory. Supply the actual path to the saved file if it is elsewhere.

~~~text
node tools/notebook.mjs PullInLab-notebook.json
node tools/notebook.mjs PullInLab-notebook.json --csv
node tools/notebook.mjs PullInLab-notebook.json --routes
node tools/notebook.mjs PullInLab-notebook.json --project 04C
node --test tests/notebook.test.mjs
~~~

The first command prints the four outcome counts and the first unchecked exercise. The other exports verify the full notebook before printing a readings table or a single project. Project extraction requires a saved entry for that ID. The browser and CLI share the [notebook checks](../src/notebook.mjs) and [reading functions](../src/lessons.mjs).
