module cutoff_formal (
  input wire clk, input wire reset, input wire arm,
  input wire [3:0] hold_minus_one, input wire [12:0] threshold,
  input wire valid, input wire [12:0] sample, input wire [8:0] delay_ticks,
  output wire consistent
);
  wire [4:0] dl;
  wire da, df, dover, dcut;
  wire [7:0] di;
  wire [8:0] dd, drem;
  wire dp, dlat;
  reg [8:0] ref_delay, ref_remaining;
  reg ref_pending, ref_latched;

  cutoff_controller dut (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample), .delay_ticks(delay_ticks),
    .run_length(dl), .alarm(da), .first_trip(df), .first_index(di),
    .overflow(dover), .cut_active(dcut), .formal_delay(dd),
    .formal_pending(dp), .formal_remaining(drem), .formal_cut_latched(dlat)
  );

  wire ref_cut = (ref_delay == 9'd0) ? da : ref_latched;
  assign consistent = dd==ref_delay && dp==ref_pending &&
    drem==ref_remaining && dlat==ref_latched && dcut==ref_cut;

  always @(posedge clk) begin
    if (reset || arm) begin
      ref_delay <= delay_ticks;
      ref_pending <= 1'b0;
      ref_remaining <= 9'd0;
      ref_latched <= 1'b0;
    end else if (!ref_latched) begin
      if (df) begin
        if (ref_delay <= 9'd1) begin
          ref_latched <= 1'b1;
          ref_pending <= 1'b0;
          ref_remaining <= 9'd0;
        end else begin
          ref_pending <= 1'b1;
          ref_remaining <= ref_delay - 9'd1;
        end
      end else if (ref_pending) begin
        if (ref_remaining <= 9'd1) begin
          ref_latched <= 1'b1;
          ref_pending <= 1'b0;
          ref_remaining <= 9'd0;
        end else begin
          ref_remaining <= ref_remaining - 9'd1;
        end
      end
    end
  end
endmodule
