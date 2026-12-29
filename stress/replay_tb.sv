`default_nettype none
module replay_tb;
  reg clk=0;
  reg [63:0] record;
  wire [41:0] x=record[41:0];
  wire [4:0] run_length;
  wire alarm,first_trip,overflow,cut_active;
  wire [7:0] first_index;
  wire [16:0] observed={cut_active,overflow,first_index,first_trip,alarm,run_length};
  cutoff_controller dut(clk,x[0],x[1],x[6:3],x[19:7],x[2],x[32:20],x[41:33],
                        run_length,alarm,first_trip,first_index,overflow,cut_active);
  integer fd,logfile,n,edges=0,alarms=0,trips=0,cuts=0;
  initial begin
    fd=$fopen("stim.bin","rb");
    logfile=$fopen("out.bin","wb");
    if(!fd||!logfile)$fatal(1,"file error");
    n=$fread(record,fd);
    while(n==8)begin
      // Check the newly read register directly, before continuous
      // assignments settle in the next simulator delta cycle.
      if(edges%2048==0&&record[2:0]!==3'b111)$fatal(1,"missing reset");
      #1;clk=1;#1;clk=0;#1;
      if(observed!==record[58:42])$fatal(1,"edge %0d expected %h observed %h",edges,record[58:42],observed);
      $fwrite(logfile,"%c%c%c",observed[7:0],observed[15:8],{7'd0,observed[16]});
      edges=edges+1;
      if(alarm)alarms=alarms+1;
      if(first_trip)trips=trips+1;
      if(cut_active)cuts=cuts+1;
      n=$fread(record,fd);
    end
    $fclose(fd);
    $fclose(logfile);
    if(n!=0||edges==0||edges%2048!=0)$fatal(1,"partial block");
    $display("REPLAY %0d %0d %0d %0d",edges,alarms,trips,cuts);
    $finish;
  end
endmodule
`default_nettype wire
