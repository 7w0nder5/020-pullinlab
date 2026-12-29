`default_nettype none
module guard_tb;
  reg clk=0;
  reg [111:0] rec;
  wire reset=rec[111];
  wire valid=rec[110];
  wire [10:0] request=rec[106:96];
  wire [10:0] source=rec[90:80];
  wire [13:0] mv=rec[77:64];
  wire [30:0] mask=rec[62:32];
  wire response,odd,proved;
  wire [4:0] syndrome;
  wire [2:0] status;
  wire [13:0] limit;
  guard dut(clk,reset,valid,request,source,mv,mask,response,syndrome,odd,status,limit,proved);
  wire [24:0] actual={response,limit,syndrome,odd,status,proved};
  reg [24:0] pending=0;
  integer fd,n,cycles=0,outputs=0;
  initial begin
    fd=$fopen("stim.bin","rb");
    if(!fd)$fatal(1,"open stimulus");
    n=$fread(rec,fd);
    while(n==14)begin
      #1;clk=1;#1;clk=0;#1;
      if(reset)pending=0;
      if(actual!==pending)$fatal(1,"cycle %0d got %h expected %h",cycles,actual,pending);
      if(response)outputs=outputs+1;
      pending=(valid&&!reset)?{1'b1,rec[29:16],rec[9:0]}:25'd0;
      cycles=cycles+1;
      n=$fread(rec,fd);
    end
    if(n!=0||pending!=0||cycles==0)$fatal(1,"truncated stream");
    $fclose(fd);
    $display("GUARD %0d %0d",cycles,outputs);
    $finish;
  end
endmodule
`default_nettype wire
