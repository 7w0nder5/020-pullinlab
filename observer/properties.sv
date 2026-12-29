`default_nettype none
// A reference point belongs to the output iff the observation admits it
// and an earlier reachable point lies within the travel budget. Endpoints
// are integral, so point membership plus ordered disjoint outputs tests
// all closed intervals (including a single surviving point).
module membership(input wire restart,is_long,in_range,two,split,
    input wire [1:0] previous_status,
    input wire [12:0] a,b,c,d,lo,hi,suffix,
    input wire [13:0] probe,output wire invariant,ordered,reason);
  wire [1:0] cause;
  wire [12:0] x,y,z,w;
  wire both;
  observer_join advance(restart,is_long,in_range,previous_status,a,b,c,d,two,
    lo,hi,split,suffix,cause,x,y,z,w,both);
  // If the current observation is split, the preceding A has at most
  // one component. On A only a preceding B can be split. Even after
  // expansion its two components are separated by an open interval.
  wire prior=restart||(a<=b&&b<=8000&&(!two||
    (!is_long&&c<=d&&d<=8000&&{1'b0,b}+14'd20<{1'b0,c})));
  wire current=lo<=hi&&hi<=8000&&(!split||(is_long&&hi<suffix&&suffix<=8000));
  wire legal=!in_range||(!restart&&previous_status!=0)||(prior&&current);
  // Probe spacing 1/2 also detects holes between adjacent integer bounds.
  wire [14:0] travel=is_long?15'd300:15'd20;
  wire reach=restart||(probe+travel>={a,1'b0}&&probe<={b,1'b0}+travel)||
    (two&&probe+travel>={c,1'b0}&&probe<={d,1'b0}+travel);
  wire observed=(probe>={lo,1'b0}&&probe<={hi,1'b0})||(split&&probe>={suffix,1'b0});
  wire allowed=restart||previous_status==0;
  wire result=cause==0&&((probe>={x,1'b0}&&probe<={y,1'b0})||
    (both&&probe>={z,1'b0}&&probe<={w,1'b0}));
  assign invariant=!legal||result==(allowed&&in_range&&probe<=16000&&reach&&observed);
  wire [13:0] limit=is_long ? 14'd150:14'd10;
  wire hit=restart||(lo<=b+limit&&hi+limit>=a)||
    (split&&suffix<=b+limit)||(two&&lo<=d+limit&&hi+limit>=c);
  assign reason=!legal||cause==(!allowed?3:!in_range?1:hit?0:2);
  assign ordered=!legal||((cause!=0 ? (x==0&&y==0&&!both):(x<=y&&y<=8000))&&
    (both ? (y<z&&z<=w&&w<=8000):(z==0&&w==0)));
endmodule

module control_proof(input wire clk,reset,sample_valid,begin_run,long_first,
    input wire [12:0] code,output wire invariant);
  wire expect_long,expect_pair,pending,opening,long_q,pair_q,range_q,split_q,tail_q;
  wire [8:0] ai;
  wire [9:0] bi;
  observer_control control(clk,reset,sample_valid,begin_run,long_first,code,ai,bi,
    expect_long,expect_pair,pending,opening,long_q,pair_q,range_q,split_q,tail_q);
  reg phase,reverse,valid,first,second,big;
  reg [12:0] value;
  always @(posedge clk)begin
    valid<=!reset&&sample_valid;
    if(reset)begin
      phase<=0;
      reverse<=0;
    end else if(sample_valid)begin
      first<=begin_run;
      second<=!begin_run&&phase;
      big<=begin_run ? long_first:(phase^reverse);
      value<=code;
      phase<=begin_run ? 1'b1:!phase;
      if(begin_run)reverse<=long_first;
    end
  end
  wire a=code>=625&&code<=1025;
  wire b=code>=1023&&code<=1856;
  wire address=(!a||ai+625==code)&&(!b||bi+1023==code);
  wire inside_range=big ? (value>=1023&&value<=1856):(value>=625&&value<=1025);
  assign invariant=address&&expect_pair==phase&&expect_long==(reverse^phase)&&pending==valid&&
    (!valid||(first==opening&&second==pair_q&&big==long_q&&range_q==inside_range&&
      split_q==(value>=1811&&value<=1812)&&tail_q==(value==1811)));
endmodule
`default_nettype wire
