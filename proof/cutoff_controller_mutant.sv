// Deliberate verification-chain mutation: D=1 waits one extra physical edge.
// This module is never used by production RTL.
module cutoff_controller_mutant (
  input wire clk, input wire reset, input wire arm,
  input wire [3:0] hold_minus_one, input wire [12:0] threshold,
  input wire valid, input wire [12:0] sample, input wire [8:0] delay_ticks,
  output wire [4:0] run_length, output wire alarm, output wire first_trip,
  output wire [7:0] first_index, output wire overflow, output wire cut_active
);
  reg [8:0] active_delay;
  reg pending;
  reg [8:0] remaining;
  reg cut_latched;
  threshold_trip alarm_core (
    .clk(clk), .reset(reset), .arm(arm),
    .hold_minus_one(hold_minus_one), .threshold(threshold),
    .valid(valid), .sample(sample), .run_length(run_length),
    .alarm(alarm), .first_trip(first_trip), .first_index(first_index),
    .overflow(overflow)
  );
  assign cut_active = (active_delay == 9'd0) ? alarm : cut_latched;
  always @(posedge clk) begin
    if (reset || arm) begin
      active_delay <= delay_ticks;
      pending <= 1'b0;
      remaining <= 9'd0;
      cut_latched <= 1'b0;
    end else if (!cut_latched) begin
      if (first_trip) begin
        if (active_delay == 9'd0) begin
          cut_latched <= 1'b1;
          pending <= 1'b0;
          remaining <= 9'd0;
        end else begin
          pending <= 1'b1;
          remaining <= active_delay;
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
