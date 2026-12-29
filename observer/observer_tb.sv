`default_nettype none
module observer_tb;
  reg clk=0;
  reg reset,sample_valid,begin_run,long_first;
  reg [12:0] code;
  wire out_valid,out_long,out_pair,divided;
  wire [1:0] status;
  wire [12:0] a,b,c,d;
  observer dut(clk,reset,sample_valid,begin_run,long_first,code,
    out_valid,out_long,out_pair,status,a,b,c,d,divided);
  reg [95:0] row;
  wire [71:0] result={2'b0,out_valid,out_long,out_pair,divided,status,
    3'd0,a,3'd0,b,3'd0,c,3'd0,d};
  integer fd,n,count=0,responses=0,pairs=0,split=0;
  initial begin
    fd=$fopen("stim.bin","rb");
    if(!fd)$fatal(1,"missing vectors");
    n=$fread(row,fd);
    while(n==12)begin
      {reset,sample_valid,begin_run,long_first}=row[91:88];
      code=row[84:72];
      #1;clk=1;#1;clk=0;#1;
      if(result!==row[71:0])$fatal(1,"clock %0d: want %h saw %h",count,row[71:0],result);
      if(out_valid)begin
        responses=responses+1;
        if(out_pair)pairs=pairs+1;
        if(divided)split=split+1;
      end
      count=count+1;
      n=$fread(row,fd);
    end
    if(n!=0||count==0)$fatal(1,"vector size");
    $fclose(fd);
    $display("OBSERVER %0d %0d %0d %0d",count,responses,pairs,split);
    $finish;
  end
endmodule
`default_nettype wire
