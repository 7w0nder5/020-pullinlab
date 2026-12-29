`default_nettype none

module packed_prefix(input wire [15:0] word,input wire [1:0] lane,
  input wire [6:0] prefix,input wire [2:0] plane,output wire [14:0] drop);
  wire [15:0] bits;
  genvar i;
  generate for(i=0;i<16;i=i+1)begin: mask
    assign bits[i]=word[i] && (prefix>({1'b0,lane,4'd0}+i));
  end endgenerate
  function [2:0] pop4(input [3:0] v);
    pop4={2'b0,v[0]}+{2'b0,v[1]}+{2'b0,v[2]}+{2'b0,v[3]};
  endfunction
  wire [3:0] lo=pop4(bits[3:0])+pop4(bits[7:4]);
  wire [3:0] hi=pop4(bits[11:8])+pop4(bits[15:12]);
  wire [4:0] count=lo+hi;
  assign drop={10'd0,count}<<plane;
endmodule

module packed_address(input wire [2:0] profile,input wire [13:0] width,
  input wire [14:0] mv,output wire [9:0] address,output wire [6:0] prefix,output wire invalid);
  wire use_width=width!=0 && width<=8192;
  wire [12:0] offset=use_width?width[12:0]-13'd1:13'd0;
  assign address={profile,offset[12:6]};
  assign prefix=use_width?{1'b0,offset[5:0]}+7'd1:7'd0;
  assign invalid=width>8192 || mv>24000;
endmodule

// Synchronous single-port memories are external to the sequencer.
// The master holds a request only until valid && ready at the rising edge.
module packed_sequencer(input wire clk,input wire reset,input wire valid,
  input wire [6:0] prefix_in,input wire [14:0] mv,input wire invalid,
  input wire [35:0] header,input wire [15:0] word,output wire [11:0] ptr,
  output wire ready,output reg response,output reg rejected,
  output reg [14:0] limit,output reg proved,output reg [4:0] latency);
  localparam IDLE=0,HEADER=1,FETCH=2,READ=3;
  reg [1:0] state;
  reg [6:0] prefix;
  reg [14:0] query;
  reg bad;
  reg [11:0] pointer;
  reg [14:0] acc;
  reg [4:0] index,last;
  wire [14:0] base=header[35:21];
  wire [5:0] bias=header[20:15];
  wire [2:0] depth=header[14:12];
  wire [14:0] initial_limit=base-prefix*bias;
  wire [14:0] drop;
  packed_prefix part(word,index[1:0],prefix,index[4:2],drop);
  wire [14:0] result=acc-drop;
  assign ready=!reset && state==IDLE;
  assign ptr=pointer;
  always @(posedge clk)begin
    response<=0;
    rejected<=0;
    limit<=0;
    proved<=0;
    latency<=0;
    if(reset)begin
      state<=IDLE;
      index<=0;
      pointer<=0;
      acc<=0;
      last<=0;
      query<=0;
      bad<=0;
      prefix<=0;
    end else case(state)
      IDLE: if(valid)begin
        prefix<=prefix_in;
        query<=mv;
        bad<=invalid;
        state<=HEADER;
      end
      HEADER: begin
        if(bad||prefix==0||depth==0)begin
          response<=1;
          rejected<=bad;
          latency<=1;
          limit<=bad?0:initial_limit;
          proved<=!bad && query<=initial_limit;
          state<=IDLE;
        end else begin
          acc<=initial_limit;
          last<={depth,2'b00}-5'd1;
          pointer<=header[11:0];
          index<=0;
          state<=FETCH;
        end
      end
      FETCH: begin
        pointer<=pointer+12'd1;
        state<=READ;
      end
      READ: begin
        if(index==last)begin
          response<=1;
          latency<=index+5'd3;
          limit<=result;
          proved<=query<=result;
          state<=IDLE;
        end else begin
          index<=index+5'd1;
          pointer<=pointer+12'd1;
          acc<=result;
        end
      end
    endcase
  end
endmodule

module packed_core(input wire clk,input wire reset,input wire valid,
  input wire [2:0] profile,input wire [13:0] width,input wire [14:0] mv,
  output wire ready,output wire response,output wire rejected,
  output wire [14:0] limit,output wire proved,output wire [4:0] latency);
  wire [9:0] address;
  wire [6:0] prefix;
  wire invalid;
  packed_address split(profile,width,mv,address,prefix,invalid);
  reg [35:0] descriptors[0:1023];
  reg [15:0] words[0:4095];
  initial begin
    $readmemh("blocks.hex",descriptors);
    $readmemh("stream.hex",words);
  end
  wire [11:0] ptr;
  reg [35:0] header;
  reg [15:0] word;
  always @(posedge clk)begin
    header<=descriptors[address];
    word<=words[ptr];
  end
  packed_sequencer engine(clk,reset,valid,prefix,mv,invalid,header,word,ptr,
    ready,response,rejected,limit,proved,latency);
endmodule
`default_nettype wire
