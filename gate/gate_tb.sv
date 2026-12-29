`default_nettype none
module gate_tb;
  reg clk=0;
  reg [127:0] rec;
  wire ready,drive,done;
  wire [2:0] status;
  wire [13:0] width,age;
  wire [14:0] limit;
  wire [12:0] delivered;
  gate_core dut(clk,rec[67],rec[66],rec[65],rec[64],rec[127:125],rec[124:112],
    rec[111:106],rec[105:92],rec[91:77],ready,drive,done,status,width,limit,delivered,age);
  wire [63:0] actual={ready,drive,done,status,2'd0,delivered[12:11],width,
    delivered[10],limit,delivered[9:0],age};
  integer fd,n,cycles=0,outputs=0,high=0;
  initial begin
    fd=$fopen("stim.bin","rb");
    if(!fd)$fatal(1,"open stimulus");
    n=$fread(rec,fd);
    while(n==16)begin
      #1;clk=1;#1;clk=0;#1;
      if(actual!==rec[63:0])$fatal(1,"cycle %0d got %h expected %h",cycles,actual,rec[63:0]);
      if(done)outputs=outputs+1;
      if(drive)high=high+1;
      cycles=cycles+1;
      n=$fread(rec,fd);
    end
    if(n!=0||cycles==0||ready||drive||done)$fatal(1,"truncated stream");
    $fclose(fd);
    $display("GATE %0d %0d %0d",cycles,outputs,high);
    $finish;
  end
endmodule
`default_nettype wire
