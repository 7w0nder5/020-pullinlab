module threshold_formal (
  input wire clk,
  input wire reset,
  input wire arm,
  input wire [3:0] hold_minus_one,
  input wire [12:0] threshold,
  input wire valid,
  input wire [12:0] sample,
  output wire consistent
);
  wire [4:0] dut_length, ref_length;
  wire dut_alarm, ref_alarm, dut_first_trip, ref_first_trip;
  wire [7:0] dut_first_index, ref_first_index;
  wire dut_overflow, ref_overflow;
  wire [4:0] dut_limit, ref_limit;
  wire [12:0] dut_threshold, ref_threshold;
  wire [8:0] dut_valid_count, ref_valid_count;

  threshold_trip dut (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample),
    .run_length(dut_length), .alarm(dut_alarm), .first_trip(dut_first_trip),
    .first_index(dut_first_index), .overflow(dut_overflow),
    .formal_limit(dut_limit), .formal_threshold(dut_threshold),
    .formal_valid_count(dut_valid_count)
  );

  threshold_reference reference_model (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample),
    .run_length(ref_length), .alarm(ref_alarm), .first_trip(ref_first_trip),
    .first_index(ref_first_index), .overflow(ref_overflow),
    .formal_limit(ref_limit), .formal_threshold(ref_threshold),
    .formal_valid_count(ref_valid_count)
  );

  assign consistent =
    (dut_length == ref_length) &&
    (dut_alarm == ref_alarm) &&
    (dut_first_trip == ref_first_trip) &&
    (dut_first_index == ref_first_index) &&
    (dut_overflow == ref_overflow) &&
    (dut_limit == ref_limit) &&
    (dut_threshold == ref_threshold) &&
    (dut_valid_count == ref_valid_count) &&
    ((dut_length < dut_limit) || dut_alarm);
endmodule
