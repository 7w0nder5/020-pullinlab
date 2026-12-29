`default_nettype none
// Analyze the error mask relative to a clean word with tag equal to
// request. Both the position checks and the recovered tag are linear.
// A three-bit support with an available correction becomes a zero-check
// support of size four. A four-bit support receives no correction.
module four_errors(
  input wire [4:0] a,b,c,d,
  output wire triple_blocked,quad_blocked
);
  wire [30:0] mask=(31'b1<<a)^(31'b1<<b)^(31'b1<<c)^(31'b1<<d);
  wire [4:0] location;
  wire odd,proved;
  wire [2:0] status;
  wire [13:0] limit;
  guard_check relative(mask,11'd0,14'd0,location,odd,status,limit,proved);
  wire blocked=(status==2||status==3)&&limit==0&&!proved;
  wire ordered=a<b&&b<c&&c<d;
  assign triple_blocked=!ordered||d!=31||(odd&&blocked);
  assign quad_blocked=!ordered||d==31||(!odd&&blocked);
endmodule
`default_nettype wire
