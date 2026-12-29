# Full-parameter controller proof

This directory complements the existing `rtl/threshold_prove.ys` and
`rtl/cutoff_prove.ys` checks. It does not replace or modify production RTL.

`full_parameter_formal.sv` retains the existing independent history-based
threshold reference, then specifies the cut delay with a modulo-1024 physical
clock and an absolute deadline. Since `delay_ticks` is 9 bits, the maximum
scheduled distance is 511 and the deadline is reached before counter wrap.

Run with tools on PATH:

```text
python -B proof/run.py
```

Or identify the two local tool installations explicitly:

```text
python -B proof/run.py --yosys <yosys-executable> --iv-root <Icarus-root>
```

The command proves reset establishment, one-step induction of the complete
relation, and one-step induction of the explicit transition properties. It
also generates six formal witnesses covering eleven transition classes, exports their inputs,
replays every exported row against the production RTL, and confirms that a
deliberate D=1 off-by-one mutation is detected. Recomputed evidence is written
only under `out/proof/`.

The proof uses synchronous two-state semantics. It does not cover metastability,
clock-domain crossings, analog switch behavior, physical timing, power, or a
board.
