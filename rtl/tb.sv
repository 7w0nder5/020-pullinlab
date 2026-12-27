`timescale 1ns/1ps
module tb;
  reg clk=0, reset, arm, valid;
  reg [3:0] hold_minus_one;
  reg [12:0] sample;
  wire alarm;
  wire [4:0] run_length;
  cap_trip dut (
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .valid(valid), .sample(sample), .run_length(run_length), .alarm(alarm)
  );
  reg [4:0] want_count;
  reg want_alarm;
  integer fd, n, cycle=0, accepted=0;
  initial begin
    fd=$fopen("trace.txt","r");
    if (!fd) $fatal(1,"missing trace");
    while (!$feof(fd)) begin
      n=$fscanf(fd,"%d %d %d %d %d %d %d\n",reset,arm,hold_minus_one,valid,sample,want_count,want_alarm);
      if (n != 7) $fatal(1,"invalid vector at %d",cycle);
      #5 clk=1;
      #1;
      if (run_length !== want_count || alarm !== want_alarm)
        $fatal(1,"cycle %d sample %d expected %d/%b got %d/%b",
               cycle,sample,want_count,want_alarm,run_length,alarm);
      if (valid && !arm && !reset) accepted=accepted+1;
      cycle=cycle+1;
      #4 clk=0;
    end
    $fclose(fd);
    if (!accepted) $fatal(1,"empty trace");
    $display("cycles=%0d valid=%0d mismatches=0",cycle,accepted);
    $finish;
  end
endmodule
