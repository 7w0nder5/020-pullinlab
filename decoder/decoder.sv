`default_nettype none
module reachability(input wire [12:0] a,b,output wire [1:0] reason,
    output wire [8:0] short_index, output wire [9:0] long_index,output wire split);
  wire [12:0] ai=a-13'd625,bi=b-13'd1023;
  assign reason=ai>13'd400 ? 2'd1:bi>13'd812 ? 2'd2:2'd0;
  assign short_index=ai[8:0];
  assign long_index=bi[9:0];
  assign split=b==13'd1832;
endmodule

module rank_join(input wire [10:0] a0,a1,b0,b1,input wire split,
    output wire valid,tail,output wire [10:0] lo,hi);
  wire [10:0] front_lo=a0>b0 ? a0:b0;
  wire [10:0] front_hi=a1<b1 ? a1:b1;
  wire [10:0] back_lo=a0>11'd1206 ? a0:11'd1206;
  wire [10:0] back_hi=a1<11'd1210 ? a1:11'd1210;
  wire front=front_lo<front_hi;
  assign tail=split&&!front&&back_lo<back_hi;
  assign valid=front||tail;
  assign lo=tail ? back_lo:front_lo;
  assign hi=tail ? back_hi:front_hi;
endmodule

module decoder(input wire clk,reset,request,input wire [12:0] first,second,
    output wire ready,response,input wire take,output wire [1:0] status,
    output wire tail,output wire [15:0] lower,upper);
  wire [1:0] reason;
  wire [8:0] ai;
  wire [9:0] bi;
  wire split;
  reachability gate(first,second,reason,ai,bi,split);
  reg [21:0] short_rom[0:511],long_rom[0:1023];
  reg [15:0] floor_rom[0:2047];
  initial begin
    $readmemh("short.hex",short_rom);
    $readmemh("long.hex",long_rom);
    $readmemh("floor.hex",floor_rom);
  end
  reg [21:0] a,b;
  reg [15:0] position;
  wire [10:0] addr;
  wire [2:0] stage;
  always @(posedge clk)begin
    a<=short_rom[ai];
    b<=long_rom[bi];
    position<=floor_rom[addr];
  end
  sequencer control(clk,reset,request,take,reason,split,a,b,position,addr,
                    ready,response,status,tail,lower,upper,stage);
endmodule

module sequencer(input wire clk,reset,request,take,input wire [1:0] reason,input wire split,
    input wire [21:0] a,b,input wire [15:0] position,output wire [10:0] addr,
    output wire ready,response,output reg [1:0] status,output reg tail,
    output reg [15:0] lower,upper,output wire [2:0] stage);
  reg [1:0] reason_d;
  reg split_d;
  wire valid,back;
  wire [10:0] lo,hi;
  rank_join joiner(a[21:11],a[10:0],b[21:11],b[10:0],split_d,valid,back,lo,hi);
  localparam [2:0] IDLE=0,JOIN=1,LOW=2,HIGH=3,HOLD=4;
  reg [2:0] state;
  reg [10:0] high_addr;
  assign stage=state;
  assign addr=state==JOIN ? lo:high_addr;
  assign ready=state==IDLE&&!reset;
  assign response=state==HOLD&&!reset;

  always @(posedge clk)begin
    if(reset)begin
      state<=IDLE;
      status<=0;
      tail<=0;
      lower<=0;
      upper<=0;
      reason_d<=0;
      split_d<=0;
      high_addr<=0;
    end else case(state)
      IDLE:if(request)begin
        reason_d<=reason;
        split_d<=split;
        state<=JOIN;
      end
      JOIN:begin
        high_addr<=hi;
        status<=reason_d!=0 ? reason_d:!valid ? 2'd3:2'd0;
        tail<=reason_d==0&&back;
        state<=LOW;
      end
      LOW:begin
        lower<=status==0 ? position:16'd0;
        state<=HIGH;
      end
      HIGH:begin
        upper<=status==0 ? position+16'd1:16'd0;
        state<=HOLD;
      end
      HOLD:if(take)state<=IDLE;
      default:state<=IDLE;
    endcase
  end
endmodule
`default_nettype wire
