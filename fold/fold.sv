`default_nettype none
// Word positions 1..30 occupy bits 0..29. Bit 30 covers the entire word.
// The source address and flip mask are test ports for the replay instrument.
module guard_check(
  input wire [30:0] received,
  input wire [10:0] request,
  input wire [13:0] mv,
  output wire [4:0] syndrome,
  output wire odd,
  output wire [2:0] status,
  output wire [13:0] limit,
  output wire proved
);
  guard_columns columns(received,syndrome,odd);
  guard_decide decide(received,request,mv,syndrome,odd,status,limit,proved);
endmodule

module guard_columns(input wire [30:0] received,output wire [4:0] syndrome,output wire odd);
  assign syndrome[0]=^(received & 31'h15555555);
  assign syndrome[1]=^(received & 31'h26666666);
  assign syndrome[2]=^(received & 31'h38787878);
  assign syndrome[3]=^(received & 31'h3f807f80);
  assign syndrome[4]=^(received & 31'h3fff8000);
  assign odd=(^received[29:0])^received[30];
endmodule

module guard_decide(
  input wire [30:0] received,
  input wire [10:0] request,
  input wire [13:0] mv,
  input wire [4:0] syndrome,
  input wire odd,
  output wire [2:0] status,
  output wire [13:0] limit,
  output wire proved
);
  wire bad=odd ? syndrome==31 : syndrome!=0;
  wire [30:0] repaired=received ^ (odd ? (31'b1 << (syndrome-1'b1)) : 31'b0);
  // A parity-only error has syndrome zero. No payload bit changes.
  wire [24:0] payload={repaired[29:16],repaired[14:8],repaired[6:4],repaired[2]};
  wire [13:0] value=payload[13:0];
  wire [10:0] mix;
  assign mix[0]=value[10];
  assign mix[1]=value[4]^value[12];
  assign mix[2]=value[11]^value[12];
  assign mix[3]=value[8];
  assign mix[4]=value[13];
  assign mix[5]=value[2];
  assign mix[6]=value[3];
  assign mix[7]=value[7];
  assign mix[8]=value[1]^value[5];
  assign mix[9]=value[0]^value[9];
  assign mix[10]=value[6];
  wire [10:0] tag=payload[24:14]^mix;
  assign status=(request>=1422 || mv>12000) ? 3'd4 :
                bad ? 3'd2 : tag!=request ? 3'd3 :
                value>12000 ? 3'd5 : odd ? 3'd1 : 3'd0;
  assign limit=status<2 ? value : 14'd0;
  assign proved=status<2 && mv<=value;
endmodule

module guard_pipeline(
  input wire clk,reset,launch,
  input wire [30:0] received,
  input wire [10:0] request,
  input wire [13:0] mv,
  output reg response,
  output reg [4:0] syndrome,
  output reg odd,
  output reg [2:0] status,
  output reg [13:0] limit,
  output reg proved
);
  wire [4:0] location;
  wire parity,pass;
  wire [2:0] reason;
  wire [13:0] decoded;
  guard_check check_word(received,request,mv,location,parity,reason,decoded,pass);
  always @(posedge clk)begin
    response<=launch&&!reset;
    {syndrome,odd,status,limit,proved}<=launch&&!reset ?
      {location,parity,reason,decoded,pass} : 24'd0;
  end
endmodule

module guard(
  input wire clk,reset,valid,
  input wire [10:0] request,source,
  input wire [13:0] mv,
  input wire [30:0] flips,
  output wire response,
  output wire [4:0] syndrome,
  output wire odd,
  output wire [2:0] status,
  output wire [13:0] limit,
  output wire proved
);
  reg [30:0] words[0:2047];
  initial $readmemh("bounds.hex",words);
  reg [30:0] word,mask;
  reg [10:0] addr;
  reg [13:0] step;
  reg launch;
  always @(posedge clk)begin
    word<=words[source];
    mask<=flips;
    addr<=request;
    step<=mv;
    launch<=valid&&!reset;
  end
  guard_pipeline stage(clk,reset,launch,word^mask,addr,step,
    response,syndrome,odd,status,limit,proved);
endmodule
`default_nettype wire
