// Independent reference. Threshold detection uses the history-based model;
// delay state is expressed as the absolute count of physical edges remaining.
module cutoff_reference (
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
  reg [8:0] saved_delay;
  reg waiting;
  reg [8:0] edges_left;
  reg switched;

  threshold_reference alarm_reference (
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

  assign cut_active = (saved_delay == 9'd0) ? alarm : switched;
`ifdef FORMAL
  assign formal_delay = saved_delay;
  assign formal_pending = waiting;
  assign formal_remaining = edges_left;
  assign formal_cut_latched = switched;
`endif

  always @(posedge clk) begin
    if (reset || arm) begin
      saved_delay <= delay_ticks;
      waiting <= 1'b0;
      edges_left <= 9'd0;
      switched <= 1'b0;
    end else if (!switched) begin
      if (first_trip) begin
        if (saved_delay == 9'd0 || saved_delay == 9'd1) begin
          switched <= 1'b1;
          waiting <= 1'b0;
          edges_left <= 9'd0;
        end else begin
          waiting <= 1'b1;
          edges_left <= saved_delay - 9'd1;
        end
      end else if (waiting) begin
        if (edges_left == 9'd1) begin
          switched <= 1'b1;
          waiting <= 1'b0;
          edges_left <= 9'd0;
        end else begin
          edges_left <= edges_left - 9'd1;
        end
      end
    end
  end
endmodule
