`timescale 1ns/1ps
// Verify the 54 MHz digital side. No model of PLL acquisition or jitter.
module rate_uart_tb;
  reg clk=0,locked=0;
  wire tx;
  rate_system dut(.clk(clk),.locked(locked),.tx(tx));
  always #9.259 clk=!clk;
  integer fd,i,j,want;
  reg [7:0] value;
  initial begin
    fd=$fopen("expected.bin","rb");
    if(fd==0)$fatal(1,"missing reference");
    repeat(10) @(negedge clk);
    if(tx!==1)$fatal(1,"TX not idle during reset");
    locked=1;
    // Interrupt a partial header. A fresh lock must restart the whole stream.
    @(negedge tx);
    repeat(160) @(negedge clk);
    locked=0;
    repeat(10) @(negedge clk);
    if(tx!==1)$fatal(1,"lock loss did not clear TX");
    locked=1;
    for(i=0;i<81928;i=i+1) begin
      @(negedge tx);
      repeat(27) @(posedge clk);
      if(tx!==0)$fatal(1,"start bit %0d",i);
      for(j=0;j<8;j=j+1) begin
        repeat(54) @(posedge clk);
        value[j]=tx;
      end
      repeat(54) @(posedge clk);
      want=$fgetc(fd);
      if(tx!==1 || want<0 || value!==want[7:0])
        $fatal(1,"frame byte %0d expected %02x got %02x stop=%b",i,want,value,tx);
    end
    if($fgetc(fd)>=0)$fatal(1,"trailing reference");
    $fclose(fd);
    repeat(10000) begin @(posedge clk); if(tx!==1)$fatal(1,"extra UART data"); end
    $display("uart bytes=81928 frames=5120 clocks_per_bit=54 mismatches=0");
    $finish;
  end
  initial begin
    repeat(46000000) @(posedge clk);
    $fatal(1,"timeout byte=%0d",i);
  end
endmodule
