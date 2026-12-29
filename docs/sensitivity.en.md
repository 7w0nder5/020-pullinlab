# Can changing one reading prevent a stop?

[中文](sensitivity.md) · [Section 12](index.html?lang=en#sensitivity) · [Choose a path and policies](comparison.en.md)

Choose **+1 avoids a stop**. Clocks start at zero. Select clock 21, then use the arrow keys to inspect clocks 22 and 23. Each cell replaces one sample in the original trace. **Find minimum** returns to clock 21.

![One extra count advances switch-off by 0.625 microseconds.](sensitivity.png)

## Three outcomes

1. On path 23248 at phase 14, B trips at 1696. Raising clock 21 from 1695 to 1696 moves switch-off from 14.6484375 µs to 14.0234375 µs. The stop at 15.60091 µs disappears. Lowering clock 22 alone to 1695 delays the switch and the plate still reaches the stop. Clock 23 comes after the trip has latched.
2. Choose **−3 causes a stop**. At phase 15, lowering clock 21 from 1698 to 1695 delays the switch by one sample. The plate reaches the stop at 15.53227 µs. Only clock 21 can alter the stop verdict on this trace.
3. Choose **No reversal example**. On path 9 at phase 0, A requires four consecutive readings of 1504 or more. Of 15 single-sample tests, five change the first trip and one changes the switch action. All reach the stop. Use the event table to check which commands arrive in time.

## Why one test per clock is enough

For a threshold H, the comparator emits low for codes 0 through H−1 and high for H through 8191. Changing a reading within its own group leaves every logic input unchanged. The nearest code across the boundary is H or H−1. Checking each of these replacements gives the smallest absolute single-sample change that reverses the stop verdict. Ties go to the earlier clock.

The [algorithm](../src/sensitivity.mjs) scans backward to record each leading run of highs and the next completed run. A forward scan keeps the run length on the left. Raising a low joins the two runs. Lowering a high resets the counter. An earlier latched trip survives either change. This computes all first trips in O(L) time and space for L readings. Mechanical integrations have a separate cost. Equal switch times with the same load share a result.

Only the digital input to the comparator changes. The analog front end, initial motion, phase and all other samples stay fixed. The solver recomputes motion after switch-off. A stop means the plate reaches 80% of the gap within the observation window. This test gives no probability for persistent noise, device tolerances or long-term safety.

## Reproduce the cases

```sh
node tools/sensitivity.mjs --phase 14 --clock 21
node tools/sensitivity.mjs --phase 15 --csv
node tools/sensitivity.mjs --id 9 --phase 0 --rule 1 --all
node --test tests/sensitivity.test.mjs
```

Defaults are ID 23248, phase 14, rule 3, delay 32 and load 16. See the [section 11 key](comparison.en.md). Each CSV row is a separate test. Times are in µs and blank cells indicate events outside the observation window or absent events. Saved projects retain the selected policy and manual clock. Automatic selection stores a null clock and runs again on load.

