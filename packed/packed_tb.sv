`default_nettype none
module packed_tb;
  reg clk=0;
  reg [63:0] rec;
  wire ready,response,rejected,proved;
  wire [14:0] limit;
  wire [4:0] latency;
  packed_core dut(clk,rec[31],rec[30],rec[63:61],rec[60:47],rec[46:32],
    ready,response,rejected,limit,proved,latency);
  wire [29:0] actual={ready,response,rejected,proved,2'd0,3'd0,latency,1'b0,limit};
  integer fd,n,cycles=0,outputs=0;
  initial begin
    fd=$fopen("stim.bin","rb");
    if(!fd)$fatal(1,"open stimulus");
    n=$fread(rec,fd);
    while(n==8)begin
      #1;clk=1;#1;clk=0;#1;
      if(actual!==rec[29:0])$fatal(1,"cycle %0d got %h expected %h",cycles,actual,rec[29:0]);
      if(response)outputs=outputs+1;
      cycles=cycles+1;
      n=$fread(rec,fd);
    end
    if(n!=0||cycles==0||!ready||response)$fatal(1,"truncated stream");
    $fclose(fd);
    $display("PACKED %0d %0d",cycles,outputs);
    $finish;
  end
endmodule
`default_nettype wire
