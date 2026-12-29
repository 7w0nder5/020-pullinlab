# 51.2 million model steps per second from a 12 MHz input

[中文](README.md) · [Local replay](../../docs/rate.html?lang=en) · [Online replay](https://7w0nder5.github.io/7w0nder5/labs/020-rate.html?lang=en) · [Build record](results.json) · [Original design](../README.md)

A 100 kHz period divided into 512 steps gives a 19.53125 ns grid. The FPGA replays stored codes from one of 32 phases per observation, accepting one sample every 625 ns on average. **The rate applies within an observation window.** There is no external ADC in this test. The mechanical equations were solved offline.

## What changed

The [old implementation](../implementation.json) was routed for 12 MHz with estimated limits of 44.31–45.79 MHz. The new design breaks up the path from block RAM through selection and comparison to the alarm register. It keeps CLK on pin 35 and TX on pin 9 of iCEBreaker v1.0e.

1. [SB_PLL40_PAD](rate_board.sv) multiplies 12 MHz by 72 and divides by 16. Loss of lock clears the startup register asynchronously. Reset release takes four clock edges after lock.
2. [The engine](rate_engine.sv) reads four ROMs, registers the selected code and compares it one stage early. The pipeline fills before step zero. Wait cycles hold the read address, decision and event counters. The design assumes these ROMs, these rules and at most 32 samples per phase.
3. A zero-delay command fires on the alarm edge. Longer delays count enabled steps only. An extra cycle captures events at the final step. The engine shares a counter across phases, rules and cases and predecodes the final delay slot. The UART byte enable is also computed early.
4. A separate shift register overlaps transmission with the next observation. Backpressure stalls the engine between windows. At 1 Mbaud with 8N1, each 16-byte record takes at least 160 µs on the wire. A window spans just 372–780 model steps. Continuous gapless capture is outside this design.

## Routing and deadlines

nextpnr propagates the 12 MHz input through the PLL. Its quantized constraint is 54.019 MHz. Rate calculations use the nominal 54 MHz output. Each run uses 467 logic cells, 12 RAM blocks and one PLL. Timing failure stops the build.

| Seed | Estimated limit (MHz) | Meets propagated constraint |
| --- | ---: | --- |
| 1 | 58.527 | Yes |
| 2 | 56.854 | Yes |
| 3 | 58.527 | Yes |

These are offline estimates. Three routing seeds do not characterize process, voltage or temperature variation.

Step k uses edge `floor((135k + 64) / 128)`. Any 128 consecutive intervals span 135 clocks, averaging 51.2 million steps/s. Steps are 18.519 or 37.037 ns apart. The absolute phase error stays within half a clock (9.260 ns) without accumulating. Consecutive samples for one phase are 33 or 34 clocks apart. A specification requiring exactly 19.53125 ns between every edge would need a uniform clock and new timing analysis.

For case 23248, phase 11, threshold 1504, four consecutive samples and a delay of 64 steps, the alarm occurs at step 715. The command at step 779 lands on edge 822. Compared with the original uninterrupted trajectory, 10.053 ns of ideal lead time shrinks to 2.675 ns. Adding a hypothetical 3 ns delay puts the command 0.325 ns late. The comparison holds the ADC codes fixed and excludes PLL jitter, output propagation, driver switching and motion after cutoff.

## Reproduce from the repository root

```sh
node fpga/rate/deadlines.mjs
node fpga/rate/timing.mjs
node --test tests/rate.test.mjs
python -B fpga/rate/flow.py ticks
python -B fpga/rate/flow.py all --jobs 3
```

The Node commands compute the margins, regenerate the page and test the archived evidence. The Python commands require Icarus Verilog. A complete build also needs Yosys, nextpnr-ice40 and IcePack. See `python -B fpga/rate/flow.py --help`. On Windows use `--iv-root` for the directory containing bin and lib/ivl. For YoWASP supply executables with `--yosys`, `--nextpnr` and `--icepack`, and the Python package directory with `--pnr-root`. Simulation defaults to one job. Outputs go into `out/rate/`. Only a successful full run updates results.json.

- [Cycle checks](rate_engine_tb.sv) advance the original [controller](../../rtl/cutoff_controller.sv) on model steps. They cover 5,120 frames, 2,583,040 steps, 80,720 accepted samples and 140,800 wait cycles. Varying backpressure follows each frame. Record bytes are compared with a software reference.
- [UART checks](rate_uart_tb.sv) start at the digital interface after lock, interrupt the header once and sample bit centers. RTL and a generic Yosys functional netlist each return 81,928 bytes, with framing and final idle checked. This excludes PLL analog behavior and routed delays.
- Three routes are packed with IcePack. The script does not access hardware. Board operation, clock quality, external setup/hold, the analog path and actuator response remain untested. Only records leave TX. The cutoff signal stays internal.
