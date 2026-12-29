`timescale 1ns/1ps
module cutoff_tb;
  reg clk=0, reset, arm, valid;
  reg [3:0] hold_minus_one;
  reg [12:0] threshold, sample;
  reg [8:0] delay_ticks;
  wire [4:0] run_length;
  wire alarm, first_trip, overflow, cut_active;
  wire [7:0] first_index;
  reg [4:0] want_length;
  reg want_alarm, want_first_trip, want_overflow, want_cut;
  reg [7:0] want_index;
  integer fd, fields, cycles=0, accepted=0;

  cutoff_controller dut(
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .valid(valid), .sample(sample), .delay_ticks(delay_ticks),
    .run_length(run_length), .alarm(alarm), .first_trip(first_trip),
    .first_index(first_index), .overflow(overflow), .cut_active(cut_active)
  );
  initial begin
    fd=$fopen("cutoff_trace.txt","r");
    if(!fd)$fatal(1,"missing cutoff_trace.txt");
    while(!$feof(fd)) begin
      fields=$fscanf(fd,"%d %d %d %d %d %d %d %d %d %d %d %d %d\n",
        reset,arm,hold_minus_one,threshold,valid,sample,delay_ticks,
        want_length,want_alarm,want_first_trip,want_index,want_overflow,want_cut);
      if(fields!=13)$fatal(1,"invalid vector at cycle %0d",cycles);
      #5 clk=1; #1;
      if(run_length!==want_length || alarm!==want_alarm ||
         first_trip!==want_first_trip || first_index!==want_index ||
         overflow!==want_overflow || cut_active!==want_cut)
        $fatal(1,"cycle %0d expected %0d/%0b/%0b/%0d/%0b/%0b got %0d/%0b/%0b/%0d/%0b/%0b",
          cycles,want_length,want_alarm,want_first_trip,want_index,want_overflow,want_cut,
          run_length,alarm,first_trip,first_index,overflow,cut_active);
      if(valid&&!reset&&!arm)accepted=accepted+1;
      cycles=cycles+1; #4 clk=0;
    end
    $fclose(fd);
    $display("cycles=%0d valid=%0d mismatches=0",cycles,accepted);
    $finish;
  end
endmodule
