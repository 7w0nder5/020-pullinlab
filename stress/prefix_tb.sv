`default_nettype none
module prefix_tb;
  reg clk=0;
  reg [63:0] record;
  wire [41:0] pins=record[41:0];
  wire [4:0] run_length;
  wire alarm,first_trip,overflow,cut_active;
  wire [7:0] first_index;
  wire [16:0] observed={cut_active,overflow,first_index,first_trip,alarm,run_length};
  cutoff_controller dut(
    .clk(clk),.reset(pins[0]),.arm(pins[1]),.valid(pins[2]),
    .hold_minus_one(pins[6:3]),.threshold(pins[19:7]),.sample(pins[32:20]),.delay_ticks(pins[41:33]),
    .run_length(run_length),.alarm(alarm),.first_trip(first_trip),.first_index(first_index),
    .overflow(overflow),.cut_active(cut_active)
  );

  integer fd,n,ticks=0,starts=0,size;
  initial begin
    if(!$value$plusargs("size=%d",size))$fatal(1,"missing size");
    fd=$fopen("prefix.bin","rb");
    if(!fd)$fatal(1,"missing data");
    n=$fread(record,fd);
    while(n==8)begin
      if(record[59])begin
        if(record[2:0]!==3'b111)$fatal(1,"missing start reset at %0d",ticks);
        starts=starts+1;
      end else if(ticks==0)$fatal(1,"first edge must start a block");
      #1;clk=1;#1;clk=0;#1;
      if(observed!==record[58:42])$fatal(1,"bad output at %0d expected %h got %h",ticks,record[58:42],observed);
      ticks=ticks+1;
      n=$fread(record,fd);
    end
    $fclose(fd);
    if(n!=0||ticks!=size||starts==0)$fatal(1,"bad length");
    $display("PREFIX %0d %0d",ticks,starts);
    $finish;
  end
endmodule
`default_nettype wire
