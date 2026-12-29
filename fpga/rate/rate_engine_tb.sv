`timescale 1ns/1ps
// Independent cycle oracle: the existing controller advances exactly once
// per model step, on the original, unpipelined ROM stream.
module rate_engine_tb;
  `include "generated.vh"
  reg clk=0,reset=1,ready=0;
  wire valid,done;
  wire [127:0] record;
  rate_engine dut(.clk(clk),.reset(reset),.record_valid(valid),
    .record_ready(ready),.record_data(record),.finished(done));
  always #10 clk=!clk;

  reg refclk=0,arm=0;
  reg [15:0] memory [0:4095];
  reg [15:0] word;
  integer frame,scenario,phase,rule,delay_slot,length;
  integer cycle,k,delta,waits,nsteps,pauses,accepted,fd,j,b,peak;
  reg [127:0] expected;
  reg sample_enable;
  wire [4:0] streak;
  wire [7:0] first;
  wire alarm,pulse,overflow,cut;
  cutoff_controller oracle(
    .clk(refclk),.reset(reset),.arm(arm),.valid(sample_enable),
    .sample(word[12:0]),.threshold(generated_threshold(rule[1:0])),
    .hold_minus_one(generated_hold_minus_one(rule[1:0])),
    .delay_ticks(generated_delay(delay_slot[3:0])),.run_length(streak),
    .alarm(alarm),.first_trip(pulse),.first_index(first),
    .overflow(overflow),.cut_active(cut));
  task clock_reference;
    begin #1 refclk=1; #1 refclk=0; end
  endtask
  initial begin
    $readmemh("case_000000009.hex",memory,0,1023);
    $readmemh("case_000000171.hex",memory,1024,2047);
    $readmemh("case_000000173.hex",memory,2048,3071);
    $readmemh("case_000023248.hex",memory,3072,4095);
    fd=$fopen("expected.bin","rb");
    if(!fd)$fatal(1,"missing reference");
    if($fseek(fd,8,0)!=0)$fatal(1,"missing header");
    nsteps=0; pauses=0; accepted=0; peak=0;
    repeat(3) @(negedge clk);
    clock_reference();
    @(negedge clk); reset=0;
    for(frame=0;frame<5120;frame=frame+1) begin
      scenario=frame/1280; phase=frame/40%32; rule=frame/10%4; delay_slot=frame%10;
      length=generated_case_length(scenario[1:0]);
      arm=1; clock_reference(); arm=0;
      for(j=0;j<16;j=j+1) begin
        b=$fgetc(fd);
        if(b<0)$fatal(1,"short stream");
        expected={expected[119:0],b[7:0]};
      end
      // Count from the first strobe, with no knowledge of the accumulator.
      while(dut.step!==1) @(negedge clk);
      cycle=0;
      for(k=0;k<length;k=k+1) begin
        while(dut.step!==1) begin
          if(valid)$fatal(1,"unexpected event during wait");
          pauses=pauses+1; cycle=cycle+1;
          @(negedge clk);
          if(dut.first_trip || {dut.run_length,dut.alarm,dut.cut_active}!=={streak,alarm,cut})
            $fatal(1,"state changed on fractional wait");
        end
        delta=128*cycle-135*k;
        if(delta < -63 || delta > 64 || dut.tick!==k)
          $fatal(1,"timing frame=%0d tick=%0d cycle=%0d",frame,k,cycle);
        if(delta>peak) peak=delta;
        word=memory[1024*scenario+k];
        sample_enable=word[15] && k%32==phase;
        if(dut.valid!==sample_enable)$fatal(1,"wrong phase frame=%0d tick=%0d",frame,k);
        if(sample_enable)accepted=accepted+1;
        clock_reference();
        @(negedge clk);
        if({dut.run_length,dut.alarm,dut.first_trip,dut.first_index,dut.overflow,dut.cut_active}
          !== {streak,alarm,pulse,first,overflow,cut})
          $fatal(1,"controller frame=%0d tick=%0d",frame,k);
        cycle=cycle+1; nsteps=nsteps+1;
      end
      @(negedge clk);
      for(waits=0;waits<=frame%13;waits=waits+1) begin
        if(valid!==1 || record!==expected || dut.step!==0)
          $fatal(1,"stalled frame=%0d got=%h want=%h",frame,record,expected);
        @(negedge clk);
      end
      ready=1; @(negedge clk); ready=0;
    end
    if(!done || $fgetc(fd)>=0)$fatal(1,"missing terminal state");
    $fclose(fd);
    $display("frames=%0d steps=%0d pauses=%0d samples=%0d peak128=%0d mismatches=0",frame,nsteps,pauses,accepted,peak);
    $finish;
  end
  initial begin
    repeat(3000000) @(posedge clk);
    $fatal(1,"timeout frame=%0d",frame);
  end
endmodule
