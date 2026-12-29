`timescale 1ns/1ps
`default_nettype none
// The first rising edge outside reset has index 0. Read settled outputs
// on the following rising edge before its nonblocking assignments fire.
module link_pulses;
  link_tb tb();
  integer tick=0;
  integer fd;
  reg [2047:0] file_name;
  initial begin
    if(!$value$plusargs("PULSES=%s",file_name))$fatal(1,"missing pulses output");
    fd=$fopen(file_name,"w");
    if(!fd)$fatal(1,"cannot write pulses");
  end
  always @(posedge tb.clk) begin
    if(!tb.reset)begin
      if((^{tb.dut.byte_valid,tb.dut.start_error,tb.dut.framing_error,tb.sync_acquired,
            tb.record_valid,tb.error_valid,tb.stream_complete,tb.synced})===1'bx)
        $fatal(1,"unknown pulse output");
      if(tb.dut.byte_valid || tb.dut.start_error || tb.dut.framing_error)
        $fdisplay(fd,"R %0d %0d %0d",tick-1,
          {tb.dut.start_error,tb.dut.framing_error,tb.dut.byte_valid},
          tb.dut.byte_valid ? tb.dut.byte_data : 8'd0);
      if(tb.sync_acquired || tb.record_valid || tb.error_valid || tb.stream_complete)
        $fdisplay(fd,"P %0d %0d %0d %0d %0d %0d",tick-1,
          {tb.stream_complete,tb.record_valid,tb.error_valid,tb.sync_acquired},
          tb.synced,tb.received_bytes,tb.frame_index,tb.error_valid ? tb.error_code : 4'd0);
      tick=tick+1;
    end
  end
endmodule
`default_nettype wire
