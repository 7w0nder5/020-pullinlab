`default_nettype none
// The proof script exposes existing DUT registers without altering
// the synthesized source. Reference data holds the bitwise union and
// intersection of the PREVIOUS records, rather than a baseline word.
module consistency_proof(input wire clk,reset,restart,record_valid,
    input wire [39:0] word,input wire [4:0] unused_flags,output wire invariant);
  wire [39:0] base;
  wire [3:0] count,first;
  wire [4:0] seen,group_mask;
  wire pulse,group_valid;
  consistency dut(.clk(clk),.reset(reset),.restart(restart),.record_valid(record_valid),
    .flags({unused_flags,word[39:37]}),.first_index(word[36:29]),
    .first_alarm_tick(word[28:13]),.valid_samples(word[12:5]),.final_run_length(word[4:0]),
    .mismatch_pulse(pulse),.group_valid(group_valid),.group_mask(group_mask),
    .first_difference(first),.base(base),.count(count),.seen(seen));

  reg [39:0] hi,lo;
  reg [9:0] slot;
  reg [3:0] first_ref;
  reg [4:0] mask_ref;
  reg pulse_ref,valid_ref;

  function automatic [4:0] reduce_fields(input [39:0] changed);
    reduce_fields={changed[39:37]!=0,changed[36:29]!=0,changed[28:13]!=0,
                   changed[12:5]!=0,changed[4:0]!=0};
  endfunction
  function automatic [3:0] index_of(input [9:0] onehot);
    integer j;
    begin
      index_of=0;
      for(j=1;j<10;j=j+1)if(onehot[j])index_of=j;
    end
  endfunction
  wire [39:0] extended_hi=hi|word;
  wire [39:0] extended_lo=lo&word;
  always @(posedge clk)begin
    pulse_ref<=0;
    valid_ref<=0;
    if(reset||restart)begin
      hi<=0;
      lo<=0;
      slot<=1;
      first_ref<=0;
      mask_ref<=0;
    end else if(record_valid)begin
      slot<={slot[8:0],slot[9]};
      if(slot[0])begin
        hi<=word;
        lo<=word;
        first_ref<=0;
      end else begin
        hi<=extended_hi;
        lo<=extended_lo;
        if(hi==lo&&extended_hi!=extended_lo)begin
          pulse_ref<=1;
          first_ref<=index_of(slot);
        end
        if(slot[9])begin
          valid_ref<=1;
          mask_ref<=reduce_fields(extended_hi^extended_lo);
        end
      end
    end
  end
  wire contents=slot[0]||(((lo&base)==lo)&&((hi|base)==hi)&&seen==reduce_fields(hi^lo));
  assign invariant=count<10&&slot==(10'd1<<count)&&contents&&
    first==first_ref&&group_valid==valid_ref&&group_mask==mask_ref&&pulse==pulse_ref;
endmodule
`default_nettype wire
