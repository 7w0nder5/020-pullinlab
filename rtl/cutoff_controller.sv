// Programmable threshold alarm with a physical-clock switch-off delay.
// reset > arm > valid inside threshold_trip. reset and arm also clear the
// switch-off state and capture delay_ticks for the new frame.
module cutoff_controller (
  input  wire        clk,
  input  wire        reset,
  input  wire        arm,
  input  wire [3:0]  hold_minus_one,
  input  wire [12:0] threshold,
  input  wire        valid,
  input  wire [12:0] sample,
  input  wire [8:0]  delay_ticks,
  output wire [4:0]  run_length,
  output wire        alarm,
  output wire        first_trip,
  output wire [7:0]  first_index,
  output wire        overflow,
  output wire        cut_active
`ifdef FORMAL
  , output wire [8:0] formal_delay,
  output wire         formal_pending,
  output wire [8:0]   formal_remaining,
  output wire         formal_cut_latched,
  output wire [4:0]   formal_limit,
  output wire [12:0]  formal_threshold,
  output wire [8:0]   formal_valid_count
`endif
);
  reg [8:0] active_delay;
  reg       pending;
  reg [8:0] remaining;
  reg       cut_latched;

  threshold_trip alarm_core (
    .clk(clk), .reset(reset), .arm(arm),
    .hold_minus_one(hold_minus_one), .threshold(threshold),
    .valid(valid), .sample(sample),
    .run_length(run_length), .alarm(alarm), .first_trip(first_trip),
    .first_index(first_index), .overflow(overflow)
`ifdef FORMAL
    , .formal_limit(formal_limit), .formal_threshold(formal_threshold),
    .formal_valid_count(formal_valid_count)
`endif
  );

  // The alarm output is already a frame-latched threshold result. Selecting
  // it for D=0 avoids a pulse-to-latch hand-off hazard in the combinational
  // output path. Nonzero delays use the controller's own latch.
  assign cut_active = (active_delay == 9'd0) ? alarm : cut_latched;

`ifdef FORMAL
  assign formal_delay = active_delay;
  assign formal_pending = pending;
  assign formal_remaining = remaining;
  assign formal_cut_latched = cut_latched;
`endif

  always @(posedge clk) begin
    if (reset) begin
      active_delay <= delay_ticks;
      pending <= 1'b0;
      remaining <= 9'd0;
      cut_latched <= 1'b0;
    end else if (arm) begin
      active_delay <= delay_ticks;
      pending <= 1'b0;
      remaining <= 9'd0;
      cut_latched <= 1'b0;
    end else if (!cut_latched) begin
      if (first_trip) begin
        if (active_delay <= 9'd1) begin
          // D=0 is already asserted combinationally. D=1 asserts now, one
          // physical edge after the trip edge.
          cut_latched <= 1'b1;
          pending <= 1'b0;
          remaining <= 9'd0;
        end else begin
          pending <= 1'b1;
          remaining <= active_delay - 9'd1;
        end
      end else if (pending) begin
        if (remaining <= 9'd1) begin
          cut_latched <= 1'b1;
          pending <= 1'b0;
          remaining <= 9'd0;
        end else begin
          remaining <= remaining - 9'd1;
        end
      end
    end
  end
endmodule
