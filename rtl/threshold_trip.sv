// Programmable sampled alarm. Samples and threshold are unsigned 13-bit codes.
// reset > arm > valid. No valid input is accepted during reset or arm.
module threshold_trip (
  input  wire        clk,
  input  wire        reset,
  input  wire        arm,
  input  wire [3:0]  hold_minus_one,
  input  wire [12:0] threshold,
  input  wire        valid,
  input  wire [12:0] sample,
  output reg  [4:0]  run_length,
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
  reg [4:0] limit;
  reg [12:0] active_threshold;
  // Number of valid inputs already accepted, saturated at 256.
  reg [8:0] valid_count;

  wire above = (sample >= active_threshold);
  wire [4:0] incremented = run_length + 5'd1;
  wire [7:0] current_index = valid_count[8] ? 8'hff : valid_count[7:0];

`ifdef FORMAL
  assign formal_limit = limit;
  assign formal_threshold = active_threshold;
  assign formal_valid_count = valid_count;
`endif

  always @(posedge clk) begin
    if (reset) begin
      limit <= 5'd1;
      active_threshold <= 13'd1536;
      valid_count <= 9'd0;
      run_length <= 5'd0;
      alarm <= 1'b0;
      first_trip <= 1'b0;
      first_index <= 8'd0;
      overflow <= 1'b0;
    end else if (arm) begin
      limit <= {1'b0, hold_minus_one} + 5'd1;
      active_threshold <= threshold;
      valid_count <= 9'd0;
      run_length <= 5'd0;
      alarm <= 1'b0;
      first_trip <= 1'b0;
      first_index <= 8'd0;
      overflow <= 1'b0;
    end else begin
      // A first-trip indication is a one-physical-clock pulse.
      first_trip <= 1'b0;
      if (valid) begin
        if (valid_count[8]) begin
          overflow <= 1'b1;
        end else begin
          valid_count <= valid_count + 9'd1;
        end

        if (!above) begin
          run_length <= 5'd0;
        end else if (run_length < limit) begin
          run_length <= incremented;
          if ((incremented == limit) && !alarm) begin
            alarm <= 1'b1;
            first_trip <= 1'b1;
            first_index <= current_index;
          end
        end
      end
    end
  end
endmodule
