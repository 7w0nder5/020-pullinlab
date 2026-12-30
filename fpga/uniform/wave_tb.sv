`timescale 1fs/1fs
module wave_tb;
  reg clk=0, run=0, send=0;
  wire tx, overrun;
  event_tx dut(clk,run,send,24'h123456,tx,overrun);
  always #9765625 clk = ~clk;

  integer trace, current_gap, n;
  reg busy_pre, tx_pre, overrun_pre;
  always @(posedge clk) begin
    if (!run) n=0;
    else begin
      busy_pre = dut.busy;
      tx_pre = tx;
      overrun_pre = overrun;
      #1; // 1 fs after the active edge, once nonblocking assignments settle.
      $fdisplay(trace,"%0d,%0d,%b,%b,%b,%b,%b,%b,%b,%0d,%0d,%0d",
          current_gap,n,send,busy_pre,dut.busy,tx_pre,tx,
          overrun_pre,overrun,dut.pending,dut.left,dut.timer);
      n=n+1;
    end
  end

  task automatic check(input integer gap);
    begin
      current_gap=gap;
      run=0; send=0;
      repeat (8) @(negedge clk);
      run=1; send=1;
      @(negedge clk);
      send=0;
      repeat (gap-1) @(negedge clk);
      send=1;
      @(negedge clk);
      send=0;
      repeat (25) @(negedge clk);
      $display("gap=%0d overrun=%b tx_at_start=%b",gap,overrun,tx);
      if (overrun !== (gap < 368) || tx !== (gap < 368))
        $fatal(1, "unexpected result at gap %0d",gap);
      // Keep RUN high past the last stop bit. Capture cycles 0 through 759.
      repeat (760-gap-26) @(negedge clk);
    end
  endtask

  initial begin
    trace=$fopen("wave.csv","w");
    if(!trace) $fatal(1,"cannot open wave.csv");
    $fdisplay(trace,"gap,cycle,send,busy_pre,busy,tx_pre,tx,overrun_pre,overrun,pending,left,timer");
    $dumpfile("wave.vcd");
    $dumpvars(0,clk,run,send,dut.busy,tx,overrun,dut.pending,dut.left,dut.timer);
    check(367); check(368); check(372);
    $fclose(trace);
    $finish;
  end
endmodule
