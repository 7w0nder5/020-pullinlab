// Independent history-based reference for threshold_trip.
module threshold_reference (
  input  wire        clk,
  input  wire        reset,
  input  wire        arm,
  input  wire [3:0]  hold_minus_one,
  input  wire [12:0] threshold,
  input  wire        valid,
  input  wire [12:0] sample,
  output wire [4:0]  run_length,
  output reg         alarm,
  output reg         first_trip,
  output reg  [7:0]  first_index,
  output reg         overflow
`ifdef FORMAL
  , output wire [4:0]  formal_limit,
  output wire [12:0] formal_threshold,
  output wire [8:0]  formal_valid_count
`endif
);
  reg [3:0] active_hold_minus_one;
  reg [12:0] active_threshold;
  reg [8:0] valid_count;
  reg [15:0] history;

  wire [15:0] mask = 16'hffff >> (4'd15 - active_hold_minus_one);
  wire high = (sample >= active_threshold);
  wire [15:0] next_history = high ? {history[14:0], 1'b1} : 16'd0;
  wire fires = ((next_history & mask) == mask);
  wire [7:0] current_index = valid_count[8] ? 8'hff : valid_count[7:0];

  function automatic [4:0] trailing_highs;
    input [15:0] bits;
    input [3:0] maximum_minus_one;
    integer index;
    reg active;
    begin
      trailing_highs = 5'd0;
      active = 1'b1;
      for (index = 0; index < 16; index = index + 1) begin
        if (index <= maximum_minus_one) begin
          if (active && bits[index])
            trailing_highs = trailing_highs + 5'd1;
          else
            active = 1'b0;
        end
      end
    end
  endfunction

  assign run_length = trailing_highs(history, active_hold_minus_one);

`ifdef FORMAL
  assign formal_limit = {1'b0, active_hold_minus_one} + 5'd1;
  assign formal_threshold = active_threshold;
  assign formal_valid_count = valid_count;
`endif

  always @(posedge clk) begin
    if (reset) begin
      active_hold_minus_one <= 4'd0;
      active_threshold <= 13'd1536;
      valid_count <= 9'd0;
      history <= 16'd0;
      alarm <= 1'b0;
      first_trip <= 1'b0;
      first_index <= 8'd0;
      overflow <= 1'b0;
    end else if (arm) begin
      active_hold_minus_one <= hold_minus_one;
      active_threshold <= threshold;
      valid_count <= 9'd0;
      history <= 16'd0;
      alarm <= 1'b0;
      first_trip <= 1'b0;
      first_index <= 8'd0;
      overflow <= 1'b0;
    end else begin
      first_trip <= 1'b0;
      if (valid) begin
        history <= next_history;
        if (valid_count[8]) begin
          overflow <= 1'b1;
        end else begin
          valid_count <= valid_count + 9'd1;
        end
        if (!alarm && fires) begin
          alarm <= 1'b1;
          first_trip <= 1'b1;
          first_index <= current_index;
        end
      end
    end
  end
endmodule
