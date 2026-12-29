`timescale 1ns/1ps
module threshold_tb;
  reg clk = 0;
  reg reset, arm, valid;
  reg [3:0] hold_minus_one;
  reg [12:0] threshold, sample;
  wire [4:0] run_length;
  wire alarm, first_trip, overflow;
  wire [7:0] first_index;

  threshold_trip dut (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample),
    .run_length(run_length), .alarm(alarm), .first_trip(first_trip),
    .first_index(first_index), .overflow(overflow)
  );

  reg [4:0] want_length;
  reg want_alarm, want_first_trip, want_overflow;
  reg [7:0] want_first_index;
  integer fd, fields, cycle = 0, accepted = 0;
  initial begin
    fd = $fopen("threshold_trace.txt", "r");
    if (!fd) $fatal(1, "missing threshold_trace.txt");
    while (!$feof(fd)) begin
      fields = $fscanf(fd, "%d %d %d %d %d %d %d %d %d %d %d\n",
        reset, arm, hold_minus_one, threshold, valid, sample,
        want_length, want_alarm, want_first_trip, want_first_index, want_overflow);
      if (fields != 11) $fatal(1, "invalid vector at cycle %0d", cycle);
      #5 clk = 1;
      #1;
      if (run_length !== want_length || alarm !== want_alarm ||
          first_trip !== want_first_trip || first_index !== want_first_index ||
          overflow !== want_overflow)
        $fatal(1,
          "cycle %0d expected %0d/%0b/%0b/%0d/%0b got %0d/%0b/%0b/%0d/%0b",
          cycle, want_length, want_alarm, want_first_trip, want_first_index,
          want_overflow, run_length, alarm, first_trip, first_index, overflow);
      if (valid && !arm && !reset) accepted = accepted + 1;
      cycle = cycle + 1;
      #4 clk = 0;
    end
    $fclose(fd);
    if (!accepted) $fatal(1, "empty threshold trace");
    $display("cycles=%0d valid=%0d mismatches=0", cycle, accepted);
    $finish;
  end
endmodule
