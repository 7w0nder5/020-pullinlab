`timescale 1fs/1fs
// Exact 19.53125 ns period in integer femtoseconds. The receiver never
// consults the transmitter's counter, ready signal or internal state.
module stream_tb;
  reg clk=0,run=0;
  reg [12:0] adc=0;
  wire tx, overrun;
  always #9765625 clk=!clk;
  `ifdef LIVE
    localparam integer FRAMES=512, PIPE=27;
    reg [12:0] words[0:262143];
    live_core dut(.clk(clk),.run(run),.adc(adc),.tx(tx),.overrun(overrun));
    function integer size(input integer number); size=512; endfunction
  `else
    localparam integer FRAMES=5120, PIPE=29;
    sweep_core dut(.clk(clk),.run(run),.tx(tx),.overrun(overrun));
    function integer size(input integer number);
      case(number/1280)
        0: size=458;
        1: size=408;
        2: size=372;
        default: size=780;
      endcase
    endfunction
  `endif
  integer fd,source,cycle,i,b,t,j,edge_count,start,prev,gap,min_gap,k,octets;
  reg [7:0] want,value;
  reg [9:0] uart;
  integer wire_clocks;
  task advance;
    begin
      @(negedge clk);
      cycle=cycle+1;
      if(overrun!==0)$fatal(1,"overrun at %0d",cycle);
      `ifdef LIVE
        adc=cycle<262144 ? words[cycle] : 0;
      `endif
    end
  endtask
  initial begin
    fd=$fopen("wire.bin","wb");
    source=$fopen("reference.bin","rb");
    if(!fd || !source)$fatal(1,"missing input or output");
    `ifdef LIVE
      $readmemh("live.hex",words);
    `endif
    repeat(8) @(negedge clk);
    run=1;
    // Abort a partially transmitted packet and start a fresh capture.
    repeat(600) @(negedge clk);
    run=0;
    repeat(8) @(negedge clk);
    if(tx!==1 || overrun!==0)$fatal(1,"restart failed");
    `ifdef LIVE
      adc=words[0];
    `endif
    run=1; cycle=0; edge_count=0; prev=0; min_gap=10000; octets=0;
    for(i=0;i<FRAMES;i=i+1) begin
      edge_count=edge_count+size(i);
      start=edge_count+PIPE;
      while(cycle<start-1) begin
        advance();
        if(tx!==1)$fatal(1,"early start at clock %0d frame %0d",cycle,i);
      end
      if(i!=0) begin
        gap=start-prev-342;
        if(gap<min_gap)min_gap=gap;
      end
      prev=start; wire_clocks=0;
      for(j=0;j<4;j=j+1) begin
        k=$fgetc(source);
        if(k<0)$fatal(1,"short reference");
        want=k[7:0]; uart={1'b1,want,1'b0};
        for(b=0;b<10;b=b+1) begin
          // The k-th bit finishes after ceil(k*128/15) clock periods.
          t=((j*10+b+1)*128+14)/15;
          while(wire_clocks<t) begin
            advance();
            wire_clocks=wire_clocks+1;
            if(tx!==uart[b])
              $fatal(1,"frame=%0d byte=%0d bit=%0d clock=%0d tx=%b expected=%h",
                     i,j,b,cycle,tx,want);
          end
          if(b>0 && b<9)value[b-1]=tx;
        end
        $fwrite(fd,"%c",value); octets=octets+1;
      end
      if(wire_clocks!=342)$fatal(1,"wrong packet duration");
    end
    if($fgetc(source)>=0)$fatal(1,"trailing data");
    repeat(100) begin advance(); if(tx!==1)$fatal(1,"unexpected extra bit"); end
    $fclose(source); $fclose(fd);
    $display("frames=%0d edges=%0d bytes=%0d clocks_per_packet=342 min_idle=%0d overruns=0 mismatches=0",
              FRAMES,edge_count,octets,min_gap);
    $finish;
  end
  initial begin
    repeat(2700000) @(posedge clk);
    $fatal(1,"timeout");
  end
endmodule
