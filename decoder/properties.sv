`default_nettype none
module front_proof(input wire [12:0] a,b,output wire invariant);
  wire [1:0] reason;
  wire [8:0] short_index;
  wire [9:0] long_index;
  wire split;
  reachability dut(a,b,reason,short_index,long_index,split);
  wire first=a>=625&&a<=1025;
  wire second=b>=1023&&b<=1835;
  assign invariant=(reason==0)==(first&&second)&&
                   (reason==1)==!first&&(reason==2)==(first&&!second)&&
                   split==(b==1832)&&
                   (!first||(short_index<=400&&short_index+625==a))&&
                   (!second||(long_index<=812&&long_index+1023==b));
endmodule

module join_proof(input wire [10:0] a0,a1,b0,b1,index,input wire split,output wire invariant);
  wire valid,tail;
  wire [10:0] lo,hi;
  rank_join dut(a0,a1,b0,b1,split,valid,tail,lo,hi);
  wire first=index>=a0&&index<a1;
  wire left=index>=b0&&index<b1;
  wire right=split&&index>=1206&&index<1210;
  wire nonempty=valid&&lo<hi;
  wire point=nonempty&&lo<=index&&index<hi;
  wire forward=a0<a1&&b0<b1&&a1>b0&&a0<b1;
  wire backward=a0<a1&&split&&a1>1206&&a0<1210;
  assign invariant=(valid==nonempty)&&(valid==(forward||backward))&&
    (tail==(!forward&&backward))&&(point==(first&&(left||(!forward&&right))));
endmodule
module sequencer_proof(input wire clk,reset,request,take,input wire [1:0] reason,input wire split,
    input wire [21:0] a,b,input wire [15:0] position,output wire invariant);
  wire [10:0] addr;
  wire [2:0] stage;
  wire ready,response,tail;
  wire [1:0] status;
  wire [15:0] lower,upper;
  sequencer dut(clk,reset,request,take,reason,split,a,b,position,addr,
                ready,response,status,tail,lower,upper,stage);
  reg [4:0] slot;
  reg paused;
  reg [34:0] previous;
  always @(posedge clk)begin
    paused<=response&&!take;
    previous<={status,tail,lower,upper};
    if(reset)slot<=1;
    else if(slot[0])slot<=request ? 2:1;
    else if(slot[4])slot<=take ? 1:16;
    else slot<=slot<<1;
  end
  assign invariant=stage<5&&slot==(5'b00001<<stage)&&
    ready==(slot[0]&&!reset)&&response==(slot[4]&&!reset)&&
    (!paused||(slot[4]&&previous=={status,tail,lower,upper}));
endmodule
`default_nettype wire
