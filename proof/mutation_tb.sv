module mutation_tb;
  reg clk = 0, reset = 0, arm = 0, valid = 0;
  reg [3:0] hold_minus_one = 0;
  reg [12:0] threshold = 1, sample = 0;
  reg [8:0] delay_ticks = 1;
  wire [4:0] good_run, bad_run;
  wire good_alarm, good_trip, good_overflow, good_cut;
  wire bad_alarm, bad_trip, bad_overflow, bad_cut;
  wire [7:0] good_index, bad_index;
  integer cycle_count = 0;
  cutoff_controller good (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample), .delay_ticks(delay_ticks),
    .run_length(good_run), .alarm(good_alarm), .first_trip(good_trip),
    .first_index(good_index), .overflow(good_overflow), .cut_active(good_cut));
  cutoff_controller_mutant bad (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample), .delay_ticks(delay_ticks),
    .run_length(bad_run), .alarm(bad_alarm), .first_trip(bad_trip),
    .first_index(bad_index), .overflow(bad_overflow), .cut_active(bad_cut));
  task tick;
    begin
      #1 clk = 1; #1; cycle_count = cycle_count + 1; #1 clk = 0;
    end
  endtask
  initial begin
    reset = 1; tick(); reset = 0;
    arm = 1; tick(); arm = 0;
    valid = 1; sample = 1; tick(); valid = 0; sample = 0;
    tick();
    if (good_cut !== 1 || bad_cut !== 0) $fatal(1, "mutation was not detected");
    $display("mutation_detected edge=%0d good_cut=%0d bad_cut=%0d", cycle_count, good_cut, bad_cut);
    $finish;
  end
endmodule
