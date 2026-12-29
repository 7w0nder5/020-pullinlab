# 11 · Two policies on the same samples

[中文](comparison.md) · [Open comparison](index.html?lang=en#comparison) · [Resistive discharge](discharge.en.md)

Press / and search for “ID”. Choose **#23248 · Ramp**. A requires four consecutive codes of at least 1504. B needs one code of at least 1696. Both policies start with the same sample phase and allow 0.625 µs from trip to switch-off. R C₀ is 0.3125 µs.

## One code short on clock 21

Clocks start at zero. Select adjacent phase cells 13, 14 and 15 to see the changes.

|Phase|18|19|20|21|22|First A|First B|Stop|
|---:|---:|---:|---:|---:|---:|---:|---:|---|
|13|1503|1558|1619|1693|1792|22|22|Both|
|14|1505|1560|1621|1695|1796|21|22|B only|
|15|1507|1562|1624|1698|1800|21|21|Neither|

At phase 14, clock 18 starts A's streak. Clock 21 completes the streak while B is one code short. A disconnects the source at 14.0234375 µs and travel peaks at 62.63%. B disconnects one sample later at 14.6484375 µs and the plate reaches the stop at 15.60091 µs. Choose **Replay B** to inspect the energy balance in 10.

For **#9 · Step** at phase 0, B trips at 7.5 µs. A takes until 8.75 µs to accumulate four samples. Its command would arrive after the sustained-drive stop at 8.93991 µs. Only A reaches the stop. These examples were selected to demonstrate the two mechanisms.

## Replay contract

All runs use a 100 kHz device, 25% readout parasitics, a pole at f₀ and a separate actuator shunt of 25% C₀. IDs index 32 × 256 × 32 = 262,144 parameter combinations.

- Voltage in percent is 85 plus the remainder after dividing the ID by 32.
- Damping is the integer quotient of ID divided by 32, modulo 256, divided by 1000.
- Rise time in periods is the integer quotient of ID divided by 8192, divided by 4. Zero denotes a step.

Every path tests 32 sample phases, four trip policies, four delays and four discharge settings. Both streak plots use the common sustained-drive samples. Values after the first trip are for inspection only. Control follows each policy's own first trip and switch time. Choosing the same rule as the other side swaps the two sides.

## Reproduction

```sh
node tools/comparison.mjs --id 9 --phase 0
node tools/comparison.mjs --id 23248 --phase 14 --samples
node tools/comparison.mjs --id 23248 --phase 14 --csv
node tools/comparison.mjs --id 23248 --phase 14 --left 3 --right 1 --delay 32 --load 16
```

Rules 0–3 are 1504/N1, 1504/N4, 1536/N4 and 1696/N1. Use 0, 16, 32 or 64 for `--delay` and 0, 4, 16 or 64 for `--load`. Both use T₀/512 ticks. Load 0 is an ideal cut. CSV times use µs. Blank events were absent during observation.

The [main solver](../src/population.mjs) writes 85 little-endian 32-bit words per path. Word 0 is the sustained-drive stop flag. Four words encode trips, 16 encode actual cuts and 64 encode controlled stops. Bit p represents phase p. The [independent solver](../validation/population.cpp) integrates the readout pole together with motion, then solves for terminal voltage during discharge. See the [block verification commands](../NEXT.md). Phases sharing one trajectory do not represent independent devices.

