// Sampled capacitance alarm. Sample is unsigned C/C0 in units of 1/1024.
// arm takes priority and loads the persistence setting for the entire frame.
// No valid input is accepted during reset or arm.
module cap_trip (
  input  wire        clk,
  input  wire        reset,
  input  wire        arm,
  input  wire [3:0]  hold_minus_one,
  input  wire        valid,
  input  wire [12:0] sample,
  output reg  [4:0]  run_length,
  output reg         alarm
`ifdef FORMAL
  , output wire [4:0] formal_limit
`endif
);
  reg [4:0] limit;
`ifdef FORMAL
  assign formal_limit = limit;
`endif
  wire above = (sample >= 13'd1536);
  always @(posedge clk) begin
    if (reset) begin
      limit <= 5'd1;
      run_length <= 0;
      alarm <= 0;
    end else if (arm) begin
      limit <= {1'b0, hold_minus_one} + 5'd1;
      run_length <= 0;
      alarm <= 0;
    end else if (valid) begin
      if (!above) begin
        run_length <= 0;
      end else if (run_length < limit) begin
        run_length <= run_length + 5'd1;
        if ((run_length + 5'd1) == limit) alarm <= 1;
      end
    end
  end
endmodule
