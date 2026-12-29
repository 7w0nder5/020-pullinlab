`default_nettype none
// Receive-only instrument. A group completes one clock after the parser
// accepts its tenth record. Keep the parser's original error indication.
module checked_link(
  input wire clk,reset,rx,
  output wire sync_acquired,synced,record_valid,stream_complete,
  output wire [12:0] frame_index,
  output wire error_valid,
  output wire [3:0] error_code,
  output wire [31:0] error_byte_index,received_bytes,
  output wire mismatch_pulse,group_valid,
  output wire [4:0] group_mask,
  output wire [3:0] first_difference
);
  wire [4:0] final_run_length;
  wire [7:0] valid_samples,first_index,flags;
  wire [15:0] first_alarm_tick;
  link_top input_path(.clk(clk),.reset(reset),.rx(rx),
    .sync_acquired(sync_acquired),.synced(synced),.record_valid(record_valid),
    .frame_index(frame_index),.first_alarm_tick(first_alarm_tick),
    .final_run_length(final_run_length),.flags(flags),.first_index(first_index),
    .valid_samples(valid_samples),.stream_complete(stream_complete),
    .error_valid(error_valid),.error_code(error_code),.error_byte_index(error_byte_index),
    .received_bytes(received_bytes));
  consistency monitor(.clk(clk),.reset(reset),.restart(error_valid||sync_acquired),
    .record_valid(record_valid),.final_run_length(final_run_length),
    .valid_samples(valid_samples),.first_alarm_tick(first_alarm_tick),
    .first_index(first_index),.flags(flags),.mismatch_pulse(mismatch_pulse),
    .group_valid(group_valid),.group_mask(group_mask),.first_difference(first_difference));
endmodule
`default_nettype wire
