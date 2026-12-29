`timescale 1ns/1ps
`default_nettype none
module link_tb;
  localparam integer MAX_BYTES=81928;
  localparam integer MAX_EDGES=315088;
  reg clk=0;
  reg reset=1;
  reg rx=1;
  wire sync_acquired,synced,record_valid,stream_complete,error_valid;
  wire [12:0] frame_index;
  wire [31:0] case_id,error_byte_index,received_bytes;
  wire [4:0] phase,final_run_length;
  wire [1:0] rule;
  wire [8:0] delay_ticks;
  wire [15:0] first_alarm_tick,cut_tick;
  wire [7:0] flags,first_index,valid_samples;
  wire [3:0] error_code;
  reg [7:0] stream [0:MAX_BYTES-1];
  integer length,stop_fault,gap_after,start_glitch_before,i;
  integer frame_events,error_events,sync_events,complete_events;
  reg [1023:0] stream_file,observed_file;
  reg [31:0] edge_ticks [0:MAX_EDGES-1];
  integer edge_count,total_ticks,observed_fd,sampled_ticks;
  reg replay=0,observing=0,previous_rx=1;

  link_top dut(.clk(clk),.reset(reset),.rx(rx),.sync_acquired(sync_acquired),
    .synced(synced),.record_valid(record_valid),.frame_index(frame_index),
    .case_id(case_id),.phase(phase),.rule(rule),.delay_ticks(delay_ticks),
    .first_alarm_tick(first_alarm_tick),.cut_tick(cut_tick),
    .final_run_length(final_run_length),.flags(flags),.first_index(first_index),
    .valid_samples(valid_samples),.stream_complete(stream_complete),
    .error_valid(error_valid),.error_code(error_code),
    .error_byte_index(error_byte_index),.received_bytes(received_bytes));

  always #1 clk=~clk;

  task automatic drive_level(input reg value,input integer clocks);
    integer k;
    begin
      @(negedge clk); rx=value;
      for(k=0;k<clocks;k=k+1)@(posedge clk);
    end
  endtask

  task automatic send_byte(input [7:0] value,input integer position);
    integer bit_number;
    begin
      if(position==start_glitch_before)begin
        drive_level(1'b0,3);
        drive_level(1'b1,12);
      end
      drive_level(1'b0,12);
      for(bit_number=0;bit_number<8;bit_number=bit_number+1)
        drive_level(value[bit_number],12);
      drive_level(position==stop_fault?1'b0:1'b1,12);
      if(position==gap_after)drive_level(1'b1,24);
    end
  endtask

  always @(posedge clk) begin
    // Observe the pin on the same active clock as the receiver. Export
    // zero-based transition ticks independently of the stimulus iterator.
    if(observing)begin
      if(rx!==0 && rx!==1)$fatal(1,"unknown rx at tick %0d",sampled_ticks);
      if(rx!==previous_rx)$fdisplay(observed_fd,"%0d",sampled_ticks);
      previous_rx=rx;
      sampled_ticks=sampled_ticks+1;
    end
    if(sync_acquired)begin
      sync_events<=sync_events+1;
      $display("SYNC %0d",received_bytes);
    end
    if(error_valid)begin
      error_events<=error_events+1;
      $display("ERROR %0d %0d",error_code,error_byte_index);
    end
    if(record_valid)begin
      frame_events<=frame_events+1;
      $display("FRAME %0d %0d %0d %0d %0d %0d %0d %0d %0d %0d %0d",
        frame_index,case_id,phase,rule,delay_ticks,first_alarm_tick,cut_tick,
        final_run_length,flags,first_index,valid_samples);
    end
    if(stream_complete)begin
      complete_events<=complete_events+1;
      $display("COMPLETE %0d %0d",frame_index,received_bytes);
    end
  end

  initial begin
    frame_events=0;
    error_events=0;
    sync_events=0;
    complete_events=0;
    replay=$value$plusargs("EDGES=%s",stream_file);
    if(replay)begin
      if(!$value$plusargs("OBSERVED=%s",observed_file))$fatal(1,"OBSERVED required");
      if(!$value$plusargs("EDGE_COUNT=%d",edge_count))$fatal(1,"EDGE_COUNT required");
      if(!$value$plusargs("TICKS=%d",total_ticks))$fatal(1,"TICKS required");
      if(edge_count<1||edge_count>MAX_EDGES)$fatal(1,"bad EDGE_COUNT");
      $readmemh(stream_file,edge_ticks,0,edge_count-1);
      observed_fd=$fopen(observed_file,"w");
      if(!observed_fd)$fatal(1,"could not write observed edges");
    end else begin
      if(!$value$plusargs("STREAM=%s",stream_file))$fatal(1,"STREAM required");
      if(!$value$plusargs("LENGTH=%d",length))$fatal(1,"LENGTH required");
      if(!$value$plusargs("STOP_FAULT=%d",stop_fault))stop_fault=-1;
      if(!$value$plusargs("GAP_AFTER=%d",gap_after))gap_after=-1;
      if(!$value$plusargs("START_GLITCH_BEFORE=%d",start_glitch_before))start_glitch_before=-1;
      if(length<1||length>MAX_BYTES)$fatal(1,"bad LENGTH");
      $readmemh(stream_file,stream,0,length-1);
    end
    repeat(4)@(posedge clk);
    @(negedge clk); reset=0;
    if(replay)begin
      sampled_ticks=0;
      observing=1;
      repeat(edge_ticks[0])@(posedge clk);
      for(i=0;i<edge_count-1;i=i+1)
        drive_level(!rx,edge_ticks[i+1]-edge_ticks[i]);
      drive_level(!rx,total_ticks-edge_ticks[edge_count-1]);
      @(negedge clk);
      observing=0;
      $fclose(observed_fd);
      if(sampled_ticks!=total_ticks||rx!==1)$fatal(1,"bad capture tail");
    end else begin
      drive_level(1'b1,24);
      for(i=0;i<length;i=i+1)send_byte(stream[i],i);
    end
    drive_level(1'b1,200);
    $display("SUMMARY %0d %0d %0d %0d %0d",frame_events,error_events,
      sync_events,complete_events,received_bytes);
    $finish;
  end
endmodule
`default_nettype wire
