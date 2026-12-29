`default_nettype none
module ratio_tb;
  reg clk=0;
  reg [207:0] rec;
  wire ready,done;
  wire [2:0] status;
  wire [19:0] syndrome;
  wire [27:0] left,right;
  ratio_core dut(clk,rec[145],rec[144],rec[207:205],rec[171:157],rec[204:192],
    rec[191:186],rec[185:172],rec[156:146],rec[143:96],ready,done,status,syndrome,left,right);
  wire [95:0] actual={ready,done,status,7'd0,syndrome,4'd0,left,4'd0,right};
  integer fd,n,cycles=0,outputs=0,passes=0,faults=0;
  initial begin
    fd=$fopen("stim.bin","rb");
    if(!fd)$fatal(1,"open stimulus");
    n=$fread(rec,fd);
    while(n==26)begin
      #1;clk=1;#1;clk=0;#1;
      if(actual!==rec[95:0])$fatal(1,"cycle %0d got %h expected %h",cycles,actual,rec[95:0]);
      if(done)outputs=outputs+1;
      if(status==1)passes=passes+1;
      if(status==4)faults=faults+1;
      cycles=cycles+1;
      n=$fread(rec,fd);
    end
    if(n!=0||cycles==0||ready||done||status!=0)$fatal(1,"truncated stream");
    $fclose(fd);
    $display("RATIO %0d %0d %0d %0d",cycles,outputs,passes,faults);
    $finish;
  end
endmodule
`default_nettype wire
