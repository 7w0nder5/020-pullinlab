`timescale 1ns/1ps
`default_nettype none
// Test a record conditioned on a clean history, starting just before
// its first byte. The expected coordinates are supplied by a second
// parser driven only with the pristine stream. No DUT logic is edited.
module fault_tb;
  reg [7:0] data [0:81927];
  reg clk=0,reset=1,ref_valid=0,fault_valid=0;
  reg [7:0] ref_data=0,fault_data=0;
  wire ref_sync,ref_record,ref_error,ref_done;
  wire [12:0] ref_index;
  wire [31:0] ref_bytes;
  pl20_parser pristine(.clk(clk),.reset(reset),.byte_valid(ref_valid),.byte_data(ref_data),
    .framing_error(1'b0),.start_error(1'b0),.sync_acquired(ref_sync),
    .record_valid(ref_record),.error_valid(ref_error),.stream_complete(ref_done),
    .frame_index(ref_index),.received_bytes(ref_bytes));
  wire valid,err;
  wire [3:0] code;
  wire [31:0] pos,nbytes;
  wire [12:0] index;
  wire [4:0] run_bits;
  wire [7:0] samples,findex,flags;
  wire [15:0] alarm_tick;
  wire [39:0] signature={flags[2:0],findex,alarm_tick,samples,run_bits};
  pl20_parser trial(.clk(clk),.reset(reset),.byte_valid(fault_valid),.byte_data(fault_data),
    .framing_error(1'b0),.start_error(1'b0),.record_valid(valid),.frame_index(index),
    .received_bytes(nbytes),.error_valid(err),.error_code(code),.error_byte_index(pos),
    .first_alarm_tick(alarm_tick),.final_run_length(run_bits),.valid_samples(samples),
    .flags(flags),.first_index(findex));

  reg issue=0,restart=0;
  reg [39:0] payload=0;
  wire pulse,done;
  wire [4:0] mask;
  wire [3:0] first;
  consistency check_group(.clk(clk),.reset(reset),.restart(restart),.record_valid(issue),
    .flags({5'b0,payload[39:37]}),.first_index(payload[36:29]),.first_alarm_tick(payload[28:13]),
    .valid_samples(payload[12:5]),.final_run_length(payload[4:0]),
    .mismatch_pulse(pulse),.group_valid(done),.group_mask(mask),.first_difference(first));

  task automatic step;
    begin
      #1 clk=1;
      #1 clk=0;
    end
  endtask
  function automatic [39:0] pristine_word(input integer f);
    integer k;
    begin
      k=8+16*f;
      pristine_word={data[k+13][2:0],data[k+14],data[k+8],data[k+9],data[k+15],data[k+12][4:0]};
    end
  endfunction

  integer f,b,j,k,fd,accepted,rejected,disagreements,limit;
  reg [2047:0] input_path,output_path;
  reg [39:0] edited;
  reg [3:0] first_pulse;
  initial begin
    if(!$value$plusargs("SOURCE=%s",input_path))$fatal(1,"missing input path");
    if(!$value$plusargs("OUTPUT=%s",output_path))$fatal(1,"missing output path");
    if(!$value$plusargs("FRAMES=%d",limit)||limit<1||limit>5120)$fatal(1,"bad limit");
    fd=$fopen(output_path,"w");
    if(!fd)$fatal(1,"cannot write results");
    $readmemh(input_path,data);
    accepted=0; rejected=0; disagreements=0;
    step();
    reset=0;
    ref_valid=1;
    for(j=0;j<8;j=j+1)begin ref_data=data[j]; step(); end
    if(ref_sync!==1'b1||ref_bytes!==8)$fatal(1,"pristine header");
    ref_valid=0;
    for(f=0;f<limit;f=f+1)begin
      k=8+f*16;
      if(pristine.synced!==1||pristine.record_offset!==0||pristine.expected_frame_index!==f||
         ref_bytes!==k)$fatal(1,"bad prefix at %d",f);
      for(b=0;b<128;b=b+1)begin
        // Copy only parser context. All 16 bytes still pass through
        // the unmodified shift register and field/order checks.
        trial.synced=pristine.synced;
        trial.header_index=pristine.header_index;
        trial.record_offset=pristine.record_offset;
        trial.record_shift=pristine.record_shift;
        trial.received_bytes=pristine.received_bytes;
        trial.expected_case_slot=pristine.expected_case_slot;
        trial.expected_phase=pristine.expected_phase;
        trial.expected_rule=pristine.expected_rule;
        trial.expected_delay_slot=pristine.expected_delay_slot;
        trial.expected_frame_index=pristine.expected_frame_index;
        fault_valid=1;
        for(j=0;j<16;j=j+1)begin
          fault_data=data[k+j]^((b/8==j)?(8'd1<<(b%8)):8'd0);
          step();
          if(j<15&&(valid!==0||err!==0))$fatal(1,"early decision");
        end
        fault_valid=0;
        if(nbytes!==k+16)$fatal(1,"bad accept count");
        if(err===1&&valid===0)begin
          if((code!==4&&code!==5)||pos!==k+15)$fatal(1,"wrong error position or class");
          rejected=rejected+1;
          $fdisplay(fd,"%0d 0 0",code);
        end else if(err===0&&valid===1&&index===f)begin
          accepted=accepted+1;
          edited=signature;
          restart=1; step(); restart=0;
          issue=1;
          first_pulse=0;
          for(j=0;j<10;j=j+1)begin
            payload=(j==f%10)?edited:pristine_word(f-f%10+j);
            step();
            if(done!==(j==9))$fatal(1,"group boundary");
            if(pulse===1)begin
              if(j==0||first_pulse!=0)$fatal(1,"duplicate mismatch pulse");
              first_pulse=j;
            end else if(pulse!==0)$fatal(1,"unknown pulse");
          end
          issue=0;
          if(first!==first_pulse||(^mask)===1'bx)$fatal(1,"bad mismatch position");
          if(mask!=0)disagreements=disagreements+1;
          $fdisplay(fd,"0 %0d %0d",mask,first);
        end else $fatal(1,"no unique decision");
      end
      ref_valid=1;
      for(j=0;j<16;j=j+1)begin ref_data=data[k+j]; step(); end
      ref_valid=0;
      if(ref_record!==1||ref_error!==0||ref_index!==f||ref_done!==(f==5119))
        $fatal(1,"pristine sequence mismatch");
    end
    $fclose(fd);
    $display("DONE %0d %0d %0d %0d",limit,accepted,rejected,disagreements);
    $finish;
  end
endmodule
`default_nettype wire
