module replay_tb;
  reg clk = 0;
  reg reset, arm, valid;
  reg [3:0] hold_minus_one;
  reg [12:0] threshold, sample;
  reg [8:0] delay_ticks;
  wire [4:0] run_length;
  wire alarm, first_trip;
  wire [7:0] first_index;
  wire overflow, cut_active;
  integer stream, count, row;
  integer erun, ealarm, etrip, eindex, eoverflow, ecut;
  integer mismatches = 0;

  cutoff_controller dut (
    .clk(clk), .reset(reset), .arm(arm),
    .hold_minus_one(hold_minus_one), .threshold(threshold),
    .valid(valid), .sample(sample), .delay_ticks(delay_ticks),
    .run_length(run_length), .alarm(alarm), .first_trip(first_trip),
    .first_index(first_index), .overflow(overflow), .cut_active(cut_active)
  );

  initial begin
    stream = $fopen("witness.stim", "r");
    if (stream == 0) $fatal(1, "cannot open witness.stim");
    row = 0;
    while (!$feof(stream)) begin
      count = $fscanf(stream, "%d %d %d %d %d %d %d %d %d %d %d %d %d\n",
        reset, arm, hold_minus_one, threshold, valid, sample, delay_ticks,
        erun, ealarm, etrip, eindex, eoverflow, ecut);
      if (count == 13) begin
        #1 clk = 1;
        #1;
        if (run_length !== erun || alarm !== ealarm || first_trip !== etrip ||
            first_index !== eindex || overflow !== eoverflow || cut_active !== ecut) begin
          $display("mismatch row=%0d got=%0d,%0d,%0d,%0d,%0d,%0d expected=%0d,%0d,%0d,%0d,%0d,%0d",
            row, run_length, alarm, first_trip, first_index, overflow, cut_active,
            erun, ealarm, etrip, eindex, eoverflow, ecut);
          mismatches = mismatches + 1;
        end
        #1 clk = 0;
        row = row + 1;
      end
    end
    $fclose(stream);
    $display("rows=%0d mismatches=%0d", row, mismatches);
    if (mismatches != 0) $fatal(1, "witness replay mismatch");
    $finish;
  end
endmodule
