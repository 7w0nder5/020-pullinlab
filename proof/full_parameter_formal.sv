module full_parameter_formal (
  input wire clk,
  input wire reset,
  input wire arm,
  input wire [3:0] hold_minus_one,
  input wire [12:0] threshold,
  input wire valid,
  input wire [12:0] sample,
  input wire [8:0] delay_ticks,
  output wire consistent,
  output wire properties_ok,
  output wire cover_reset_priority,
  output wire cover_arm_priority,
  output wire cover_valid_pause,
  output wire cover_delay0_trip,
  output wire cover_delay1_cut,
  output wire cover_delay511_cut,
  output wire cover_index255,
  output wire cover_overflow257,
  output wire cover_config_held,
  output wire cover_alarm_lock,
  output wire cover_cut_lock,
  output wire [4:0] observe_run_length,
  output wire observe_alarm,
  output wire observe_first_trip,
  output wire [7:0] observe_first_index,
  output wire observe_overflow,
  output wire observe_cut_active
);
  wire [4:0] dut_run, ref_run, dut_limit, ref_limit;
  wire dut_alarm, ref_alarm, dut_trip, ref_trip, dut_overflow, ref_overflow;
  wire [7:0] dut_index, ref_index;
  wire dut_cut, dut_pending, dut_cut_latched;
  wire [8:0] dut_delay, dut_remaining, dut_valid_count, ref_valid_count;
  wire [12:0] dut_threshold, ref_threshold;

  cutoff_controller dut (
    .clk(clk), .reset(reset), .arm(arm),
    .hold_minus_one(hold_minus_one), .threshold(threshold),
    .valid(valid), .sample(sample), .delay_ticks(delay_ticks),
    .run_length(dut_run), .alarm(dut_alarm), .first_trip(dut_trip),
    .first_index(dut_index), .overflow(dut_overflow), .cut_active(dut_cut),
    .formal_delay(dut_delay), .formal_pending(dut_pending),
    .formal_remaining(dut_remaining), .formal_cut_latched(dut_cut_latched),
    .formal_limit(dut_limit), .formal_threshold(dut_threshold),
    .formal_valid_count(dut_valid_count)
  );

  threshold_reference threshold_spec (
    .clk(clk), .reset(reset), .arm(arm),
    .hold_minus_one(hold_minus_one), .threshold(threshold),
    .valid(valid), .sample(sample),
    .run_length(ref_run), .alarm(ref_alarm), .first_trip(ref_trip),
    .first_index(ref_index), .overflow(ref_overflow),
    .formal_limit(ref_limit), .formal_threshold(ref_threshold),
    .formal_valid_count(ref_valid_count)
  );

  // This reference describes the nonzero delay with an absolute modulo-1024
  // physical-clock deadline. The maximum configured delay is 511, so equality
  // is unambiguous before the counter can wrap. It does not decrement a copy of
  // the DUT remaining register.
  reg [9:0] physical_clock;
  reg [8:0] spec_delay;
  reg [9:0] absolute_deadline;
  reg spec_scheduled;
  reg spec_cut_latched;

  wire ref_cut = (spec_delay == 9'd0) ? ref_alarm : spec_cut_latched;
  wire [9:0] distance_to_deadline = absolute_deadline - physical_clock;
  wire deadline_relation =
    (dut_pending == spec_scheduled) &&
    (!dut_pending ? (dut_remaining == 9'd0) :
      (dut_remaining >= 9'd1 && dut_remaining <= 9'd510 &&
       spec_delay >= 9'd2 && distance_to_deadline <= 10'd509 &&
       {1'b0, dut_remaining} == (distance_to_deadline + 10'd1)));

  always @(posedge clk) begin
    physical_clock <= physical_clock + 10'd1;
    if (reset || arm) begin
      spec_delay <= delay_ticks;
      absolute_deadline <= 10'd0;
      spec_scheduled <= 1'b0;
      spec_cut_latched <= 1'b0;
    end else if (!spec_cut_latched) begin
      if (ref_trip) begin
        if (spec_delay <= 9'd1) begin
          spec_scheduled <= 1'b0;
          spec_cut_latched <= 1'b1;
        end else begin
          absolute_deadline <= physical_clock + {1'b0, spec_delay} - 10'd1;
          spec_scheduled <= 1'b1;
        end
      end else if (spec_scheduled && physical_clock == absolute_deadline) begin
        spec_scheduled <= 1'b0;
        spec_cut_latched <= 1'b1;
      end
    end
  end

  wire threshold_equal =
    dut_run == ref_run && dut_alarm == ref_alarm && dut_trip == ref_trip &&
    dut_index == ref_index && dut_overflow == ref_overflow &&
    dut_limit == ref_limit && dut_threshold == ref_threshold &&
    dut_valid_count == ref_valid_count;

  wire phase_relation =
    !(spec_scheduled && spec_cut_latched) &&
    (!ref_alarm ? (!spec_scheduled && !spec_cut_latched) : 1'b1) &&
    (ref_trip ? (!spec_scheduled && !spec_cut_latched) : 1'b1) &&
    ((spec_scheduled || spec_cut_latched) ? (ref_alarm && !ref_trip) : 1'b1);

  assign consistent = threshold_equal &&
    ((dut_run < dut_limit) || dut_alarm) &&
    (!dut_trip || dut_alarm) && dut_valid_count <= 9'd256 &&
    (!dut_overflow || dut_valid_count == 9'd256) &&
    dut_delay == spec_delay && dut_cut_latched == spec_cut_latched &&
    deadline_relation && phase_relation && dut_cut == ref_cut;

  reg past_valid;
  reg past_reset, past_arm, past_valid_input;
  reg [3:0] past_hold_minus_one;
  reg [12:0] past_threshold_input;
  reg [8:0] past_delay_input, past_valid_count;
  reg [4:0] past_run, past_limit;
  reg [12:0] past_active_threshold;
  reg past_alarm, past_trip, past_overflow, past_cut;
  reg [7:0] past_index;
  reg [8:0] past_active_delay;

  always @(posedge clk) begin
    past_valid <= 1'b1;
    past_reset <= reset;
    past_arm <= arm;
    past_valid_input <= valid;
    past_hold_minus_one <= hold_minus_one;
    past_threshold_input <= threshold;
    past_delay_input <= delay_ticks;
    past_valid_count <= dut_valid_count;
    past_run <= dut_run;
    past_limit <= dut_limit;
    past_active_threshold <= dut_threshold;
    past_alarm <= dut_alarm;
    past_trip <= dut_trip;
    past_overflow <= dut_overflow;
    past_index <= dut_index;
    past_cut <= dut_cut;
    past_active_delay <= dut_delay;
  end

  wire reset_priority_ok = !past_valid || !past_reset ||
    (dut_limit == 5'd1 && dut_threshold == 13'd1536 &&
     dut_valid_count == 9'd0 && dut_run == 5'd0 && !dut_alarm &&
     !dut_trip && dut_index == 8'd0 && !dut_overflow && !dut_cut &&
     dut_delay == past_delay_input && !dut_pending &&
     dut_remaining == 9'd0 && !dut_cut_latched);

  wire arm_priority_ok = !past_valid || past_reset || !past_arm ||
    (dut_limit == ({1'b0, past_hold_minus_one} + 5'd1) &&
     dut_threshold == past_threshold_input && dut_valid_count == 9'd0 &&
     dut_run == 5'd0 && !dut_alarm && !dut_trip && dut_index == 8'd0 &&
     !dut_overflow && !dut_cut && dut_delay == past_delay_input &&
     !dut_pending && dut_remaining == 9'd0 && !dut_cut_latched);

  wire config_hold_ok = !past_valid || past_reset || past_arm ||
    (dut_limit == past_limit && dut_threshold == past_active_threshold &&
     dut_delay == past_active_delay);

  wire pause_ok = !past_valid || past_reset || past_arm || past_valid_input ||
    (dut_valid_count == past_valid_count && dut_run == past_run &&
     dut_alarm == past_alarm && !dut_trip && dut_index == past_index &&
     dut_overflow == past_overflow);

  wire alarm_lock_ok = !past_valid || past_reset || past_arm || !past_alarm || dut_alarm;
  wire cut_lock_ok = !past_valid || past_reset || past_arm || !past_cut || dut_cut;
  wire index_ok = !dut_trip ||
    (dut_index == (past_valid_count[8] ? 8'hff : past_valid_count[7:0]));
  wire overflow_ok = !past_valid || past_reset || past_arm || !past_valid_input ||
    (past_valid_count[8] ? dut_overflow : (dut_overflow == past_overflow));

  assign properties_ok = reset_priority_ok && arm_priority_ok &&
    config_hold_ok && pause_ok && alarm_lock_ok && cut_lock_ok &&
    index_ok && overflow_ok;

  assign cover_reset_priority = past_valid && past_reset && past_arm &&
    past_valid_input && reset_priority_ok;
  assign cover_arm_priority = past_valid && !past_reset && past_arm &&
    past_valid_input && arm_priority_ok;
  assign cover_valid_pause = past_valid && !past_reset && !past_arm &&
    !past_valid_input && pause_ok;
  assign cover_delay0_trip = dut_trip && dut_delay == 9'd0 && dut_cut;
  assign cover_delay1_cut = past_trip && past_active_delay == 9'd1 &&
    !past_cut && dut_cut;
  assign cover_delay511_cut = past_active_delay == 9'd511 &&
    !past_cut && dut_cut;
  assign cover_index255 = dut_trip && dut_index == 8'hff;
  assign cover_overflow257 = dut_overflow && dut_valid_count == 9'd256;
  assign cover_config_held = past_valid && !past_reset && !past_arm &&
    ((threshold != dut_threshold) || (delay_ticks != dut_delay)) && config_hold_ok;
  assign cover_alarm_lock = past_valid && past_alarm && dut_alarm;
  assign cover_cut_lock = past_valid && past_cut && dut_cut;
  assign observe_run_length = dut_run;
  assign observe_alarm = dut_alarm;
  assign observe_first_trip = dut_trip;
  assign observe_first_index = dut_index;
  assign observe_overflow = dut_overflow;
  assign observe_cut_active = dut_cut;
endmodule
