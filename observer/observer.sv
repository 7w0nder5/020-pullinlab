`default_nettype none
// 100 ppm position units. The next pulse is either a 1-tick charge
// (2 clocks after the last observation) or a 29-tick charge (30 clocks).
module observer_join(
    input wire restart, is_long, in_range, input wire [1:0] previous_status,
    input wire [12:0] a,b,c,d,
    input wire two,
    input wire [12:0] lo,hi,
    input wire split,input wire [12:0] suffix,
    output wire [1:0] cause,
    output wire [12:0] first_lo,first_hi,second_lo,second_hi,
    output wire both);
  function automatic [12:0] extend_left(input [12:0] x,input [12:0] step);
    extend_left=x<step ? 13'd0:x-step;
  endfunction
  function automatic [12:0] extend_right(input [12:0] x,input [12:0] step);
    extend_right=x>13'd8000-step ? 13'd8000:x+step;
  endfunction
  wire [12:0] gap=is_long ? 13'd150:13'd10;
  wire [12:0] left=restart ? 13'd0:extend_left(a,gap);
  wire [12:0] right=restart ? 13'd8000:extend_right(b,gap);
  wire [12:0] other_left=is_long ? left:extend_left(c,13'd10);
  wire [12:0] other_right=is_long ? right:extend_right(d,13'd10);
  wire [12:0] low2=is_long ? suffix:lo;
  wire [12:0] high2=is_long ? 13'd8000:hi;
  wire possible2=is_long ? split:(!restart&&two);
  wire [12:0] x=left>lo ? left:lo;
  wire [12:0] y=right<hi ? right:hi;
  wire [12:0] z=other_left>low2 ? other_left:low2;
  wire [12:0] w=other_right<high2 ? other_right:high2;
  wire front=x<=y;
  wire back=possible2&&z<=w;
  // Empty histories have no successor until a new physical run begins.
  assign cause=!restart&&previous_status!=0 ? 2'd3:
               !in_range ? 2'd1:!(front||back) ? 2'd2:2'd0;
  assign both=cause==0&&front&&back;
  assign first_lo=cause!=0 ? 13'd0:front ? x:z;
  assign first_hi=cause!=0 ? 13'd0:front ? y:w;
  assign second_lo=both ? z:13'd0;
  assign second_hi=both ? w:13'd0;
endmodule

module observer_control(
    input wire clk,reset,sample_valid,begin_run,long_first,
    input wire [12:0] code,
    output wire [8:0] short_index,output wire [9:0] long_index,
    output reg expect_long,expect_pair,
    output reg pending,opening,long_q,pair_q,range_q,split_q,tail_q);
  wire take_long=begin_run ? long_first:expect_long;
  wire [12:0] ai=code-13'd625,bi=code-13'd1023;
  assign short_index=ai[8:0];
  assign long_index=bi[9:0];
  always @(posedge clk)begin
    if(reset)begin
      expect_long<=0;
      expect_pair<=0;
      pending<=0;
      opening<=0;
      long_q<=0;
      pair_q<=0;
      range_q<=0;
      split_q<=0;
      tail_q<=0;
    end else begin
      pending<=sample_valid;
      if(sample_valid)begin
        opening<=begin_run;
        long_q<=take_long;
        pair_q<=!begin_run&&expect_pair;
        range_q<=take_long ? (bi<=13'd833):(ai<=13'd400);
        split_q<=code==13'd1811||code==13'd1812;
        tail_q<=code==13'd1811;
        expect_long<=!take_long;
        expect_pair<=begin_run||!expect_pair;
      end
    end
  end
endmodule

module observer(
    input wire clk,reset,sample_valid,begin_run,long_first,
    input wire [12:0] code,
    output reg out_valid,out_long,out_pair,
    output reg [1:0] status,
    output reg [12:0] low0,high0,low1,high1,output reg divided);
  reg [25:0] short_rom[0:511],long_rom[0:1023];
  initial begin
    $readmemh("short.hex",short_rom);
    $readmemh("long.hex",long_rom);
  end
  wire expect_long,expect_pair;
  wire pending,opening,long_q,pair_q,range_q,split_q,tail_q;
  reg [25:0] row_s,row_l;
  wire [25:0] row=long_q ? row_l:row_s;
  wire [8:0] short_index;
  wire [9:0] long_index;
  observer_control control(clk,reset,sample_valid,begin_run,long_first,code,short_index,long_index,
    expect_long,expect_pair,pending,opening,long_q,pair_q,range_q,split_q,tail_q);
  wire [1:0] next_status;
  wire [12:0] l0,h0,l1,h1;
  wire next_split;
  observer_join advance(opening,long_q,range_q,status,low0,high0,low1,high1,divided,
    row[25:13],row[12:0],split_q,tail_q ? 13'd7998:13'd7959,
    next_status,l0,h0,l1,h1,next_split);
  always @(posedge clk)begin
    row_s<=short_rom[short_index];
    row_l<=long_rom[long_index];
    if(reset)begin
      out_valid<=0;
      out_long<=0;
      out_pair<=0;
      status<=3;
      divided<=0;
      low0<=0;
      high0<=0;
      low1<=0;
      high1<=0;
    end else begin
      out_valid<=pending;
      if(pending)begin
        out_long<=long_q;
        out_pair<=pair_q;
        status<=next_status;
        low0<=l0;
        high0<=h0;
        low1<=l1;
        high1<=h1;
        divided<=next_split;
      end
    end
  end
endmodule
`default_nettype wire

