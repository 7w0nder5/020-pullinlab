`default_nettype none
module arithmetic(input wire [2:0] profile,input wire [13:0] width,
  input wire [14:0] mv,input wire [15:0] word,input wire [2:0] plane,
  input wire [1:0] lane,output wire address_ok,invalid_ok,prefix_ok,weight_ok);
  wire [9:0] address;
  wire [6:0] prefix;
  wire invalid;
  packed_address a(profile,width,mv,address,prefix,invalid);
  wire [14:0] drop;
  packed_prefix p(word,lane,prefix,plane,drop);
  reg [14:0] total;
  integer i;
  always @*begin
    total=0;
    for(i=15;i>=0;i=i-1)
      if(word[i] && lane*16+i<prefix)total=total+1'b1;
  end
  assign invalid_ok=invalid==(width>=8193||mv>=24001);
  assign address_ok=address[9:7]==profile&&
    ((width==0||width>8192) ? address[6:0]==0&&prefix==0 :
      prefix>0&&prefix<=64&&address[6:0]*64+prefix==width);
  assign prefix_ok=(drop>>plane)==total;
  assign weight_ok=drop<=2048 && (drop & ((15'd1<<plane)-1'b1))==0;
endmodule

// External synchronous descriptor. Model timing as a deadline countdown,
// independently of the fetch, plane and lane counters.
module timing(input wire clk,reset,valid,invalid,
  input wire [6:0] prefix,input wire [14:0] mv,
  input wire [35:0] raw,input wire [15:0] word,
  output wire schedule,quiet,verdict);
  wire [35:0] desc={raw[35:15],raw[14:12]==7?3'd6:raw[14:12],raw[11:0]};
  reg [35:0] header;
  always @(posedge clk)header<=desc;
  wire [11:0] ptr;
  wire ready,response,rejected,proved;
  wire [14:0] limit;
  wire [4:0] latency;
  packed_sequencer dut(clk,reset,valid,prefix,mv,invalid,header,word,ptr,
    ready,response,rejected,limit,proved,latency);
  reg [4:0] left,delay;
  reg bad,due;
  reg [14:0] query;
  wire [4:0] clocks=(invalid||prefix==0||desc[14:12]==0)?1:2+4*desc[14:12];
  always @(posedge clk)begin
    due<=0;
    if(reset)left<=0;
    else if(left!=0)begin
      due<=left==1;
      left<=left-1'b1;
    end else if(valid)begin
      left<=clocks;
      delay<=clocks;
      query<=mv;
      bad<=invalid;
    end
  end
  assign schedule=ready==(!reset&&left==0)&&response==due&&
    (!due||(latency==delay&&latency<=26&&latency!=0));
  assign quiet=response||{proved,rejected,latency,limit}==0;
  assign verdict=!due||(rejected==bad&&proved==(!bad&&query<=limit)&&(!bad||limit==0));
endmodule
`default_nettype wire
