`default_nettype none
module code_properties(input wire [10:0] address_delta,input wire [13:0] a,
  input wire [5:0] i,j,input wire [27:0] acc,input wire digit,
  output wire single_error,double_error,wrong_key,mixed_error,digit_ok);
  // For this XOR-only code, subtracting an intact row leaves exactly the
  // fault vector and key difference. Check these differences at the origin.
  wire [17:0] other={address_delta[10:8],7'd0,address_delta[7:0]};
  wire [19:0] changed,pair,wrong,wrong_changed;
  wire [47:0] measured=48'b1<<i;
  wire [47:0] extra=measured^(48'b1<<j);
  ratio_check one(measured[13:0],measured[27:14],18'b0,changed);
  ratio_check two(extra[13:0],extra[27:14],18'b0,pair);
  ratio_check substituted(14'd0,14'd0,other,wrong);
  ratio_check mixed(measured[13:0],measured[27:14],other,wrong_changed);
  assign single_error=i>=48||changed!=measured[47:28];
  assign double_error=i>=48||j>=48||i==j||pair!=extra[47:28];
  assign wrong_key=address_delta==0||wrong!=0;
  assign mixed_error=i>=48||wrong_changed!=measured[47:28];
  wire [27:0] out;
  ratio_step step(acc,a,digit,out);
  wire [28:0] ideal={acc,1'b0}+(digit?a:14'b0);
  assign digit_ok=acc>134193153||{1'b0,out}==ideal;
endmodule

module timing_properties(input wire clk,reset,valid,input wire [6:0] page,
  input wire [2:0] profile,input wire [14:0] mv,input wire [12:0] ticks,
  input wire [5:0] tail,input wire [13:0] rc,input wire [47:0] word,
  output wire restart,capture,hold,progress,report,fail_closed,quiet,correct_read,retain,range_step,initial_products);
  wire ready,done,bad,horizon,damaged;
  wire [2:0] status;
  wire [19:0] syndrome;
  wire [27:0] left,right;
  wire [4:0] phase;
  wire [17:0] key;
  ratio_unit dut(clk,reset,valid,page,profile,mv,ticks,tail,rc,word,
    ready,done,status,syndrome,left,right,phase,key,bad,horizon,damaged);
  reg prev_reset,accept,invalid,outside,prior_bad,prior_horizon,prior_damaged;
  reg [4:0] prev;
  reg [17:0] prev_key,request;
  reg [27:0] prior_left,prior_right;
  reg [19:0] prior_syndrome,expected;
  reg expected_fault;
  wire [13:0] num=word[13:0],den=word[27:14];
  wire [19:0] compare;
  ratio_check check(num,den,key,compare);
  function [27:0] bound(input [4:0] s);
    case(s)
      2: bound=28'd0;
      3: bound=28'd16383;
      4: bound=28'd49149;
      5: bound=28'd114681;
      6: bound=28'd245745;
      7: bound=28'd507873;
      8: bound=28'd1032129;
      9: bound=28'd2080641;
      10: bound=28'd4177665;
      11: bound=28'd8371713;
      12: bound=28'd16759809;
      13: bound=28'd33536001;
      14: bound=28'd67088385;
      15: bound=28'd134193153;
      16: bound=28'd268402689;
      default:bound=0;
    endcase
  endfunction
  always @(posedge clk)begin
    prior_syndrome<=syndrome;
    expected<=compare^word[47:28];
    expected_fault<=compare!=word[47:28]||num==0||num>8254||den==0||{3'd0,num}>{den,3'd0};
    prev_reset<=reset;
    accept<=ready&&valid;
    prev<=phase;
    prev_key<=key;
    request<={profile,mv};
    invalid<=ticks==0||rc==0||mv==0||mv>24000||mv[14:8]!=page;
    outside<=({4'b0,ticks}+{11'b0,tail})>{rc,3'b0};
    prior_bad<=bad;
    prior_horizon<=horizon;
    prior_damaged<=damaged;
    prior_left<=left;
    prior_right<=right;
  end
  assign restart=!prev_reset||(!done&&phase==0&&status==0&&left==0&&right==0&&syndrome==0);
  assign capture=!accept||(phase==1&&key==request&&invalid==bad&&outside==horizon&&left==0&&right==0);
  assign hold=prev_reset||prev==0||(key==prev_key&&bad==prior_bad&&horizon==prior_horizon);
  assign progress=prev_reset||prev==0||prev>=16||phase==prev+1'b1;
  assign report=prev_reset||prev!=16||(done&&phase==0&&
    status==(prior_bad?3'd3:prior_damaged?3'd4:prior_horizon?3'd5:prior_left<=prior_right?3'd1:3'd2));
  assign fail_closed=status!=1||(done&&!bad&&!damaged&&!horizon&&left<=right);
  assign correct_read=prev_reset||prev!=1||(syndrome==expected&&damaged==expected_fault);
  assign retain=prev_reset||prev<2||(syndrome==prior_syndrome&&damaged==prior_damaged);
  assign initial_products=prev_reset||prev!=1||prior_left!=0||prior_right!=0||(left==0&&right==0);
  assign range_step=prev_reset||prev<2||prev>15||prior_left>bound(prev)||prior_right>bound(prev)||
                     (left<=bound(phase)&&right<=bound(phase));
  assign quiet=prev_reset||prev>=16||(!done&&status==0);
endmodule
`default_nettype wire
