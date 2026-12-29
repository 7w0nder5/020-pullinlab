`default_nettype none
module board_tb;
  reg CLK=0;
  wire TX;
  observer_board board(CLK,TX);
  reg [7:0] expected[0:12815];
  reg [7:0] value;
  reg prior=1;
  integer fd,bytes,count=0,tick=0,edges=0,phase=-1,bit_no,wait_ticks=0;
  integer trace;
  initial begin
    fd=$fopen("expected.bin","rb");bytes=$fread(expected,fd);$fclose(fd);
    if(bytes!=12816)$fatal(1,"byte count");
    trace=$fopen("edges.txt","w");
    while(tick<1550000)begin
      #1;CLK=1;#1;CLK=0;#1;
      if(TX!==1'b0&&TX!==1'b1)$fatal(1,"unknown TX");
      if(TX!=prior)begin
        $fdisplay(trace,"%0d",tick);
        prior=TX;
        edges=edges+1;
      end
      if(count==12816)wait_ticks=wait_ticks+1;
      if(phase<0&&TX==0)begin
        if(count>=12816)$fatal(1,"data after end");
        phase=0;
        value=expected[count];
      end
      if(phase>=0)begin
        bit_no=phase/12;
        if(TX!==(bit_no==0?1'b0:bit_no==9?1'b1:value[bit_no-1]))
          $fatal(1,"TX byte %0d bit %0d tick %0d",count,bit_no,tick);
        phase=phase+1;
        if(phase==120)begin phase=-1;count=count+1;end
      end
      tick=tick+1;
    end
    $fclose(trace);
    if(count!=12816||wait_ticks<1000)$fatal(1,"incomplete stream");
    $display("BOARD %0d %0d %0d %0d",tick,count,edges,wait_ticks);
    $finish;
  end
endmodule
`default_nettype wire
