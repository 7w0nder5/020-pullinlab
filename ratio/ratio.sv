`default_nettype none
module ratio_check(input wire [13:0] a,b,input wire [17:0] key,output wire [19:0] check);
  wire [45:0] bits={key[14:8],key[17:15],key[7:0],b,a};
  assign check[0]=^(bits&46'h2a4908ae5e4b);
  assign check[1]=^(bits&46'h13e9fdc9a087);
  assign check[2]=^(bits&46'h3c17625fa3e1);
  assign check[3]=^(bits&46'h03109838252d);
  assign check[4]=^(bits&46'h0f30bceca9d2);
  assign check[5]=^(bits&46'h100f0abb311e);
  assign check[6]=^(bits&46'h348e96168178);
  assign check[7]=^(bits&46'h06ad15eae1b4);
  assign check[8]=^(bits&46'h3f7a6c3bcb07);
  assign check[9]=^(bits&46'h0c8f4ffbd50b);
  assign check[10]=^(bits&46'h0efa799be60d);
  assign check[11]=^(bits&46'h0eb460f0780e);
  assign check[12]=^(bits&46'h1beafff04b70);
  assign check[13]=^(bits&46'h0a543ff055b0);
  assign check[14]=^(bits&46'h3cc7cff066d0);
  assign check[15]=^(bits&46'h12c23aabf8e0);
  assign check[16]=^(bits&46'h37bb355bff00);
  assign check[17]=^(bits&46'h1d73ac3c8000);
  assign check[18]=^(bits&46'h3e19c33d0000);
  assign check[19]=^(bits&46'h336a60fe0000);
endmodule

module ratio_step(input wire [27:0] acc,input wire [13:0] weight,input wire digit,
  output wire [27:0] value);
  assign value={acc[26:0],1'b0}+(digit?{14'b0,weight}:28'b0);
endmodule

// Synchronous request. The memory word must be present one edge after acceptance.
// 0 accepts, 1 checks and latches the fraction, 2..15 process MSB first, 16 reports.
module ratio_unit(input wire clk,reset,valid,input wire [6:0] page,
  input wire [2:0] profile,input wire [14:0] mv,input wire [12:0] ticks,
  input wire [5:0] tail,input wire [13:0] rc,input wire [47:0] word,
  output wire ready,output reg done,output reg [2:0] status,output reg [19:0] syndrome,
  output reg [27:0] left,right,output reg [4:0] phase,output reg [17:0] key,
  output reg bad,horizon,damaged);
  reg [13:0] a,b,n,r;
  wire [13:0] total={1'b0,ticks}+{8'd0,tail};
  wire [13:0] num=word[13:0],den=word[27:14];
  wire [19:0] check;
  ratio_check code(num,den,key,check);
  wire [19:0] mismatch=check^word[47:28];
  wire [27:0] next_left,next_right;
  ratio_step acc_n(left,b,n[13],next_left);
  ratio_step acc_r(right,a,r[13],next_right);
  assign ready=phase==0&&!reset;
  always @(posedge clk)begin
    if(reset)begin
      phase<=0;done<=0;status<=0;syndrome<=0;
      key<=0;bad<=0;horizon<=0;damaged<=0;
      a<=0;b<=0;n<=0;r<=0;left<=0;right<=0;
    end else begin
      done<=0;
      status<=0;
      if(phase==0)begin
        if(valid)begin
          phase<=1;
          key<={profile,mv};
          n<=total;r<=rc;
          bad<=ticks==0||rc==0||mv==0||mv>24000||mv[14:8]!=page;
          horizon<={3'd0,total}>{rc,3'd0};
          left<=0;right<=0;syndrome<=0;damaged<=0;
        end
      end else if(phase==1)begin
        a<=num;b<=den;syndrome<=mismatch;
        damaged<=mismatch!=0||num==0||num>8254||den==0||{3'd0,num}>{den,3'd0};
        phase<=2;
      end else if(phase<=15)begin
        n<={n[12:0],1'b0};
        r<={r[12:0],1'b0};
        left<=next_left;right<=next_right;
        phase<=phase+1'b1;
      end else begin
        phase<=0;
        done<=1;
        status<=bad?3'd3:damaged?3'd4:horizon?3'd5:left<=right?3'd1:3'd2;
      end
    end
  end
endmodule

// The page and ratios.hex must be generated for the same voltage interval.
module ratio_core(input wire clk,reset,valid,input wire [2:0] profile,
  input wire [14:0] mv,input wire [12:0] ticks,input wire [5:0] tail,input wire [13:0] rc,
  input wire [10:0] address_xor,input wire [47:0] fault,
  output wire ready,done,output wire [2:0] status,output wire [19:0] syndrome,
  output wire [27:0] left,right);
  parameter [6:0] PAGE=7'd57;
  reg [47:0] table_data[0:2047];
  initial $readmemh("ratios.hex",table_data);
  reg [47:0] data,mask;
  always @(posedge clk)begin
    data<=table_data[{profile,mv[7:0]}^address_xor];
    mask<=fault;
  end
  wire [4:0] phase;
  wire [17:0] key;
  wire bad,horizon,damaged;
  ratio_unit unit(clk,reset,valid,PAGE,profile,mv,ticks,tail,rc,data^mask,ready,done,status,
                  syndrome,left,right,phase,key,bad,horizon,damaged);
endmodule
`default_nettype wire
