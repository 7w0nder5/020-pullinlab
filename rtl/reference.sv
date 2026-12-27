// Independent unary history model for synchronous two-state induction.
module reference(
  input wire clk, reset, arm, valid,
  input wire [3:0] hold_minus_one,
  input wire [12:0] sample,
  output wire consistent
);
  wire [4:0] length, limit;
  wire alarm;
  cap_trip dut(.clk(clk), .reset(reset), .arm(arm), .valid(valid), .sample(sample),
    .hold_minus_one(hold_minus_one), .run_length(length), .alarm(alarm),
    .formal_limit(limit));

  reg [15:0] streak, mask;
  reg sticky;
  wire high_code = (|sample[12:11]) || (&sample[10:9]);
  wire [15:0] next_streak = high_code ? {streak[14:0],1'b1} : 16'b0;
  always @(posedge clk) begin
    if (reset || arm) begin
      mask <= reset ? 16'h0001 : (16'hffff >> (4'd15 - hold_minus_one));
      sticky <= 0;
      streak <= 0;
    end else if (valid) begin
      streak <= next_streak;
      sticky <= sticky || ((next_streak & mask) == mask);
    end
  end
  wire [15:0] unary_limit = 16'hffff >> (5'd16 - limit);
  wire [15:0] unary_count = 16'hffff >> (5'd16 - length);
  // Include hidden configuration and saturation in the inductive invariant.
  assign consistent = (limit >= 1) && (limit <= 16) && (length <= limit)
    && (mask == unary_limit) && ((streak & mask) == unary_count) && (alarm == sticky)
    && ((length < limit) || alarm);  // saturated streaks have already fired
endmodule
