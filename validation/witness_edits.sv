// Capture results after each edge for the original trace and every allowed
// one-edge substitution. The first reset always starts a fresh simulation.
module witness_edits;
  reg clk = 0, reset, arm, valid;
  reg [3:0] hold_minus_one;
  reg [12:0] threshold, sample;
  reg [8:0] delay_ticks;
  wire [4:0] run_length;
  wire alarm, first_trip, overflow, cut_active, mutated;
  wire [7:0] first_index;
  wire [17:0] record = {run_length,alarm,first_trip,first_index,overflow,cut_active,mutated};
  cutoff_controller good(.*);
  cutoff_controller_mutant bad(
    .clk(clk), .reset(reset), .arm(arm), .hold_minus_one(hold_minus_one),
    .threshold(threshold), .sample(sample), .valid(valid),
    .delay_ticks(delay_ticks), .cut_active(mutated)
  );
  reg [41:0] original [0:513];
  integer source, output_file, rows, action, pos, j, parsed, cases, ticks;
  integer erun, ealarm, etrip, eindex, eoverflow, ecut;
  reg [1023:0] input_path, output_path;
  task replay;
    begin
      for (j=0; j<rows; j=j+1) begin
        {reset,arm,hold_minus_one,threshold,valid,sample,delay_ticks} = original[j];
        if (j==pos) begin
          case (action)
            1: begin reset=0; arm=0; valid=0; end
            2: begin reset=0; arm=0; valid=1; sample=8191; end
            3: begin reset=0; arm=0; valid=1; sample=0; end
            4: begin reset=0; arm=1; valid=0; end
            5: begin reset=1; arm=0; valid=0; end
            default: $fatal(1,"invalid substitution");
          endcase
        end
        #1 clk=1; #1;
        if (^record === 1'bx) $fatal(1,"unknown output at row %0d",j);
        $fdisplay(output_file,"%05x",record);
        #1 clk=0;
        ticks=ticks+1;
      end
      cases=cases+1;
    end
  endtask
  initial begin
    if (!$value$plusargs("input=%s",input_path) || !$value$plusargs("output=%s",output_path))
      $fatal(1,"missing paths");
    source=$fopen(input_path,"r");
    output_file=$fopen(output_path,"w");
    if (source==0 || output_file==0) $fatal(1,"cannot open files");
    rows=0; cases=0; ticks=0;
    while (!$feof(source)) begin
      parsed=$fscanf(source,"%d %d %d %d %d %d %d %d %d %d %d %d %d\n",
        reset,arm,hold_minus_one,threshold,valid,sample,delay_ticks,erun,ealarm,etrip,eindex,eoverflow,ecut);
      if (parsed==13) begin
        if (rows>=514 || (rows==0 && !reset)) $fatal(1,"invalid initial state or length");
        original[rows]={reset,arm,hold_minus_one,threshold,valid,sample,delay_ticks};
        rows=rows+1;
      end else if (parsed!=-1) $fatal(1,"malformed row");
    end
    if (rows<2) $fatal(1,"incomplete trace");
    pos=-1;
    replay();
    for (pos=1;pos<rows;pos=pos+1)
      for (action=1;action<=5;action=action+1) replay();
    $display("cases=%0d ticks=%0d",cases,ticks);
    $fclose(output_file);
    $fclose(source);
    $finish;
  end
endmodule
