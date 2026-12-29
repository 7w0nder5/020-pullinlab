`timescale 1ns/1ps
module threshold_compat_tb;
  reg clk = 0;
  reg reset, arm, valid;
  reg [3:0] hold_minus_one;
  reg [12:0] sample;
  wire [4:0] old_length, new_length;
  wire old_alarm, new_alarm;
  wire first_trip, overflow;
  wire [7:0] first_index;

  cap_trip old_dut (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .valid(valid), .sample(sample), .run_length(old_length), .alarm(old_alarm)
  );
  threshold_trip new_dut (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(13'd1536), .valid(valid), .sample(sample),
    .run_length(new_length), .alarm(new_alarm), .first_trip(first_trip),
    .first_index(first_index), .overflow(overflow)
  );

  integer fd, fields, cycle = 0, accepted = 0;
  initial begin
    fd = $fopen("threshold_compat.txt", "r");
    if (!fd) $fatal(1, "missing threshold_compat.txt");
    while (!$feof(fd)) begin
      fields = $fscanf(fd, "%d %d %d %d %d\n",
        reset, arm, hold_minus_one, valid, sample);
      if (fields != 5) $fatal(1, "invalid vector at cycle %0d", cycle);
      #5 clk = 1;
      #1;
      if (old_length !== new_length || old_alarm !== new_alarm)
        $fatal(1, "cycle %0d old %0d/%0b new %0d/%0b",
          cycle, old_length, old_alarm, new_length, new_alarm);
      if (valid && !arm && !reset) accepted = accepted + 1;
      cycle = cycle + 1;
      #4 clk = 0;
    end
    $fclose(fd);
    if (!accepted) $fatal(1, "empty compatibility trace");
    $display("cycles=%0d valid=%0d mismatches=0", cycle, accepted);
    $finish;
  end
endmodule
