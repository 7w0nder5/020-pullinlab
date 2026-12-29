`default_nettype none
module link_top (
  input  wire         clk,
  input  wire         reset,
  input  wire         rx,
  output wire         sync_acquired,
  output wire         synced,
  output wire         record_valid,
  output wire [12:0]  frame_index,
  output wire [31:0]  case_id,
  output wire [4:0]   phase,
  output wire [1:0]   rule,
  output wire [8:0]   delay_ticks,
  output wire [15:0]  first_alarm_tick,
  output wire [15:0]  cut_tick,
  output wire [4:0]   final_run_length,
  output wire [7:0]   flags,
  output wire [7:0]   first_index,
  output wire [7:0]   valid_samples,
  output wire         stream_complete,
  output wire         error_valid,
  output wire [3:0]   error_code,
  output wire [31:0]  error_byte_index,
  output wire [31:0]  received_bytes
);
  wire byte_valid,framing_error,start_error;
  wire [7:0] byte_data;

  uart_rx_12x receiver(.clk(clk),.reset(reset),.rx(rx),
    .byte_valid(byte_valid),.byte_data(byte_data),
    .framing_error(framing_error),.start_error(start_error));

  pl20_parser parser(.clk(clk),.reset(reset),.byte_valid(byte_valid),
    .byte_data(byte_data),.framing_error(framing_error),.start_error(start_error),
    .sync_acquired(sync_acquired),.synced(synced),.record_valid(record_valid),
    .frame_index(frame_index),.case_id(case_id),.phase(phase),.rule(rule),
    .delay_ticks(delay_ticks),.first_alarm_tick(first_alarm_tick),
    .cut_tick(cut_tick),.final_run_length(final_run_length),.flags(flags),
    .first_index(first_index),.valid_samples(valid_samples),
    .stream_complete(stream_complete),.error_valid(error_valid),
    .error_code(error_code),.error_byte_index(error_byte_index),
    .received_bytes(received_bytes));
endmodule
`default_nettype wire
