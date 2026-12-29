`timescale 1ns/1ps
`default_nettype none
// Observe TX only. Sample midway between consecutive active edges to avoid
// delta-cycle races. The logical unit is one board clock, indexed from zero.
module uart_trace_tb;
  reg clk=0;
  wire tx;
  board dut(.CLK(clk),.TX(tx));
  always #5 clk=~clk;

  integer fd,tick;
  reg previous;
  initial begin
    fd=$fopen("edges.txt","w");
    if(!fd)$fatal(1,"could not open edge trace");
    previous=1;
    for(tick=0;tick<15000000;tick=tick+1)begin
      @(negedge clk);
      if(tx!==0 && tx!==1)$fatal(1,"undriven TX at %0d",tick);
      if(tx!==previous)$fdisplay(fd,"%0d",tick);
      previous=tx;
    end
    if(!tx)$fatal(1,"TX has not returned to idle");
    $fclose(fd);
    $finish;
  end
endmodule
`default_nettype wire

