`timescale 1ns/1ps
`default_nettype none
module pin_tb;
  reg clk=0,reset=1,rx=1;
  wire sync_acquired,synced,record_valid,stream_complete,error_valid,mismatch_pulse,group_valid;
  wire [12:0] frame_index;
  wire [3:0] error_code,first_difference;
  wire [31:0] error_byte_index,received_bytes;
  wire [4:0] group_mask;
  checked_link dut(.clk(clk),.reset(reset),.rx(rx),.sync_acquired(sync_acquired),
    .synced(synced),.record_valid(record_valid),.stream_complete(stream_complete),
    .frame_index(frame_index),.error_valid(error_valid),.error_code(error_code),
    .error_byte_index(error_byte_index),.received_bytes(received_bytes),
    .mismatch_pulse(mismatch_pulse),.group_valid(group_valid),.group_mask(group_mask),
    .first_difference(first_difference));

  integer tick,idx,n,total,groups,records,errors,starts,mismatches;
  reg [31:0] edges[0:315087];
  reg [2047:0] path;
  initial begin
    if(!$value$plusargs("PATH=%s",path))$fatal(1,"missing path");
    if(!$value$plusargs("N=%d",n)||n<2||n>315088)$fatal(1,"bad transition count");
    if(!$value$plusargs("TOTAL=%d",total)||total>15000000||total<1)$fatal(1,"bad tick count");
    $readmemh(path,edges,0,n-1);
    idx=0; groups=0; records=0; errors=0; starts=0; mismatches=0;
    repeat(4)begin #1 clk=1; #1 clk=0; end
    reset=0;
    for(tick=0;tick<total;tick=tick+1)begin
      if(idx<n&&edges[idx]==tick)begin idx=idx+1; rx=~rx; end
      #1 clk=1;
      #1 clk=0;
      if((^{sync_acquired,synced,record_valid,stream_complete,error_valid,
            mismatch_pulse,group_valid})===1'bx)$fatal(1,"unknown output pulse");
      if(sync_acquired)begin
        $display("S %0d %0d",tick,received_bytes);
        starts=starts+1;
      end
      if(error_valid)begin
        $display("E %0d %0d %0d",tick,error_code,error_byte_index);
        errors=errors+1;
      end
      if(record_valid)begin
        $display("R %0d %0d %0d %0d",tick,frame_index,received_bytes,stream_complete);
        records=records+1;
      end
      if(mismatch_pulse)begin
        $display("M %0d %0d %0d",tick,frame_index,first_difference);
        mismatches=mismatches+1;
      end
      if(group_valid)begin
        $display("G %0d %0d %0d %0d",tick,frame_index,group_mask,first_difference);
        groups=groups+1;
      end
    end
    if(idx!=n||rx!==1)$fatal(1,"edge count differs");
    $display("END %0d %0d %0d %0d %0d %0d",starts,records,groups,errors,mismatches,received_bytes);
    $finish;
  end
endmodule
`default_nettype wire
