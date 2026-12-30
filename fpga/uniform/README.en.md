# One word every 19.53125 ns without UART backpressure

[中文](README.md) · [Online bandwidth lab](https://7w0nder5.github.io/7w0nder5/labs/020-uniform.html?lang=en) · [Offline lab](../../docs/uniform.html?lang=en) · [Six routes and functional checks](results.json)

## External reference required

The [two tops](board.sv) take an external 51.2 MHz clock on P1A10 (SG48 pin 44) through SB_GB_IO. SB_IO registers the synchronous inputs. Each rising edge samples one word. There is no fractional clock enable or UART backpressure on this path. The onboard 12 MHz oscillator on pin 35 is unused. For a bare board see the [54 MHz design](../rate/README.en.md), which gives the same average in-window rate with uneven spacing.

See the [official pin map](https://github.com/icebreaker-fpga/icebreaker-verilog-examples/blob/8d0892bf62dd5d8ae59c48c882d9ebebd1cab9c2/icebreaker/icebreaker.pcf), [Lattice global input note](https://www.latticesemi.com/support/answerdatabase/5/9/5/5951) and [pin table](README.md). Hold synchronous RUN low for at least eight clocks before starting. A low level aborts the current packet and restarts numbering. Discard any partial packet at the receiver. Allow the final packet to drain. ADC bus timing, signal integrity, clock jitter, physical converters, driver and host reception have not been tested. Routing results cover internal timing only.

## Two data paths

| Top | LC | RAM | Estimated limits in MHz | Minimum TX idle clocks |
| --- | ---: | ---: | --- | ---: |
| [live_board](live.pcf) | 237 | 0 | 56.65 / 58.81 / 58.81 | 170 |
| [sweep_board](sweep.pcf) | 414 | 8 | 58.81 / 58.81 / 58.81 | 30 |

Both target 51.2 MHz, represented as 51.200657 MHz by the router. All six runs enforce timing. The live path accepts 13 bits per edge and reports the first run of four codes at or above 1504 in each 512-word window. The reported index is the fourth code. Runs reset between windows. A pulse starting at 508 can trigger, one starting at 509 cannot. At nominal clock speed this produces 100,000 summaries per second. Full raw samples would require 665.6 Mbit/s before framing.

The sweep path reads all 2,583,040 interleaved ROM words on consecutive edges. Each phase still uses one in 32 words for its decision. The 5,120 windows span 50.45 ms before the final UART tail. The host uses the known case, phase, rule and delay order to restore all 81,928 original bytes from 20,480 wire bytes. The in-window cutoff flag compares the first alarm with the deadline. No actuator is connected.

## Capture format

[TX](stream.sv) uses nominal 6 Mbaud 8N1. Each packet has 40 bits. Bit k finishes at ceil(128k/15) clocks. Only serial bits vary between eight and nine clocks. Each packet occupies 342 clocks. Allow 25 clocks to prepare the packet and another clock to rearm. Requests at least 368 clocks apart fit. The shortest window is 372. Earlier arrivals while busy are dropped and latch the active-low overflow indicator.

The four bytes have high bits 1, 0, 0, 0. Concatenate the remaining seven bits of each in that order. Each UART byte travels LSB first.

| Bits | Field |
| --- | --- |
| 27 | Live = 1, sweep = 0 |
| 26:14 | Sequence modulo 8192 |
| 13 | Alarm present |
| 12:4 | Live sample index, or sweep cutoff flag, three-bit final count and five-bit first index |
| 3:0 | CRC over the top 24 bits, MSB first, polynomial x⁴ + x + 1, initial and final XOR zero |

The [file decoder](packets.py) rejects bad framing, CRC or sequence. CRC-4 misses some multi-bit faults. A sequence number alone cannot detect a whole wrap of missing packets or a lost live tail. Use a known capture length for completeness.

~~~sh
python -B fpga/uniform/test_packets.py
python -B fpga/uniform/build.py rtl
python -B fpga/uniform/build.py all
python -B fpga/uniform/packets.py sweep out/uniform/sweep/rtl.bin --output out/restored.bin
python -B fpga/uniform/packets.py live out/uniform/live/rtl.bin --output out/windows.csv
~~~

Run from the repository root. Tests need Python, RTL needs Icarus and a full build adds Node.js, Yosys, nextpnr-ice40 and IcePack. Use --help for tool paths. The decoder reads files only and refuses to overwrite output. [Simulation](stream_tb.sv) begins after the input registers and uses integer femtoseconds. It interrupts the first packet, checks each bit on every clock, counts packet gaps and checks overflow. Both RTL and generic functional netlists run 262,144 live samples plus the full sweep. Receiver timing checks cover ±2% relative clock offsets under an ideal center sampling model.

## Two requests at the busy boundary

[wave_tb.sv](wave_tb.sv) sends 0x123456 twice. At cycle 367 busy clears but the admission check still sees its previous high value. The second request is lost. At gaps of 368 and 372, the next start bits fall at cycles 393 and 397. Run in a fresh checkout to avoid overwriting wave.csv and wave.vcd.

~~~sh
iverilog -g2012 -I fpga -s wave_tb -o wave.vvp fpga/uniform/stream.sv fpga/uniform/wave_tb.sv
vvp wave.vvp
~~~

Each gap produces 760 cycles. The monitor reads busy_pre at the rising edge and busy 1 fs later, after nonblocking assignments have settled. The diagram models this timing. The tests check every transition of send, busy and overrun.
