`timescale 1ns/1ps
module board_tb;
  reg clk=0;
  wire tx;
  board dut(.CLK(clk),.TX(tx));
  always #41.667 clk=~clk;

  localparam integer FRAME_COUNT=5120;
  localparam integer RECORD_BYTES=16;
  localparam integer TOTAL_BYTES=8+FRAME_COUNT*RECORD_BYTES;
  integer fd,i,k,want,frame,offset,case_slot,phase_slot,rule_slot,delay_slot;
  integer decoded_case,decoded_delay,decoded_first,decoded_cut,expected_samples;
  reg [7:0] value;
  reg [7:0] record [0:15];

  function integer expected_case(input integer slot);
    begin
      case(slot)
        0: expected_case=9;
        1: expected_case=171;
        2: expected_case=173;
        default: expected_case=23248;
      endcase
    end
  endfunction
  function integer expected_length(input integer slot);
    begin
      case(slot)
        0: expected_length=458;
        1: expected_length=408;
        2: expected_length=372;
        default: expected_length=780;
      endcase
    end
  endfunction
  function integer expected_delay(input integer slot);
    begin
      case(slot)
        0: expected_delay=0;
        1: expected_delay=8;
        2: expected_delay=16;
        3: expected_delay=24;
        4: expected_delay=32;
        5: expected_delay=48;
        6: expected_delay=64;
        7: expected_delay=96;
        8: expected_delay=128;
        default: expected_delay=256;
      endcase
    end
  endfunction

  task check_record;
    begin
      frame=(i-8)/RECORD_BYTES;
      delay_slot=frame%10;
      rule_slot=(frame/10)%4;
      phase_slot=(frame/40)%32;
      case_slot=frame/1280;
      decoded_case={record[0],record[1],record[2],record[3]};
      decoded_delay={record[6],record[7]};
      decoded_first={record[8],record[9]};
      decoded_cut={record[10],record[11]};
      if(decoded_case!==expected_case(case_slot)||record[4]!==phase_slot||
         record[5]!==rule_slot||decoded_delay!==expected_delay(delay_slot))
        $fatal(1,"record order mismatch at frame %0d",frame);
      if(record[13][7:4]!==0)$fatal(1,"reserved flags set at frame %0d",frame);
      if(decoded_first==16'hffff) begin
        if(record[13][2]||record[13][0]||record[14]!==0)
          $fatal(1,"absent alarm fields disagree at frame %0d",frame);
      end else begin
        if(!record[13][2]||!record[13][0]||decoded_first%32!==phase_slot)
          $fatal(1,"alarm fields disagree at frame %0d",frame);
      end
      if(decoded_cut==16'hffff) begin
        if(record[13][3])$fatal(1,"absent cut is active at frame %0d",frame);
      end else begin
        if(!record[13][3]||decoded_first==16'hffff||
           decoded_cut-decoded_first!==decoded_delay)
          $fatal(1,"cut fields disagree at frame %0d",frame);
      end
      expected_samples=(expected_length(case_slot)+31-phase_slot)/32;
      if(record[15]!==expected_samples)
        $fatal(1,"sample count mismatch at frame %0d",frame);
    end
  endtask

  initial begin
    fd=$fopen("expected.bin","rb");
    if(!fd)$fatal(1,"cannot open expected.bin");
    for(i=0;i<TOTAL_BYTES;i=i+1)begin
      @(negedge tx);
      repeat(6)@(posedge clk);
      if(tx!==0)$fatal(1,"bad UART start at byte %0d",i);
      for(k=0;k<8;k=k+1)begin
        repeat(12)@(posedge clk);
        value[k]=tx;
      end
      repeat(12)@(posedge clk);
      if(tx!==1||^value===1'bx)$fatal(1,"bad UART data or stop at byte %0d",i);
      want=$fgetc(fd);
      if(want<0||value!==want[7:0])$fatal(1,"UART mismatch at byte %0d expected %02x got %02x",i,want,value);
      if(i<8)begin
        case(i)
          0: if(value!==8'h50)$fatal(1,"header");
          1: if(value!==8'h4c)$fatal(1,"header");
          2: if(value!==8'h32)$fatal(1,"header");
          3: if(value!==8'h30)$fatal(1,"header");
          4: if(value!==8'h76)$fatal(1,"header");
          5: if(value!==8'h30)$fatal(1,"header");
          6: if(value!==8'h30)$fatal(1,"header");
          7: if(value!==8'h31)$fatal(1,"header");
        endcase
      end else begin
        offset=(i-8)%RECORD_BYTES;
        record[offset]=value;
        if(offset==RECORD_BYTES-1)check_record();
      end
    end
    if($fgetc(fd)>=0)$fatal(1,"expected stream has trailing bytes");
    $fclose(fd);
    repeat(2000)begin @(posedge clk); if(tx!==1)$fatal(1,"TX did not remain idle after final frame"); end
    $display("bytes=%0d frames=%0d field_errors=0 mismatches=0",TOTAL_BYTES,FRAME_COUNT);
    $finish;
  end
  initial begin
    repeat(15000000)@(posedge clk);
    $fatal(1,"UART replay timeout");
  end
endmodule
