`default_nettype none
// Offline exhaustive sweep, CLK/TX only. Stream an eight-byte tag then
// one big-endian record per compatible pair, 12 clock ticks per UART bit.
module decoder_board(input wire CLK,output wire TX);
  reg [3:0] powerup=0;
  always @(posedge CLK)if(!powerup[3])powerup<=powerup+1'b1;
  wire reset=!powerup[3];

  reg [12:0] first,second;
  reg done,header_sent,busy;
  wire ready,response,tail;
  wire [1:0] status;
  wire [15:0] lower,upper;
  wire request=header_sent&&!done;
  wire take=!busy;
  decoder dut(CLK,reset,request,first,second,ready,response,take,status,tail,lower,upper);

  reg [63:0] shift;
  reg [2:0] byte_no;
  reg [3:0] bit_no,tick;
  reg tx_reg;
  assign TX=tx_reg;
  always @(posedge CLK)begin
    if(reset)begin
      first<=13'd625;
      second<=13'd1023;
      done<=0;
      header_sent<=0;
      busy<=0;
      byte_no<=0;
      bit_no<=0;
      tick<=0;
      tx_reg<=1;
      shift<=0;
    end else if(!busy)begin
      tx_reg<=1;
      byte_no<=0;
      bit_no<=0;
      tick<=0;
      if(!header_sent)begin
        shift<=64'h504c323044303031;
        header_sent<=1;
        busy<=1;
      end else if(response)begin
        if(status==0)begin
          shift<={3'd0,first,3'd0,second,lower,upper};
          busy<=1;
        end
        if(second<13'd1835)second<=second+1'b1;
        else if(first<13'd1025)begin
          first<=first+1'b1;
          second<=13'd1023;
        end else done<=1;
      end
    end else begin
      if(tick==0)case(bit_no)
        0:tx_reg<=0;
        9:tx_reg<=1;
        default:tx_reg<=shift[55+bit_no];
      endcase
      if(tick==11)begin
        tick<=0;
        if(bit_no==9)begin
          bit_no<=0;
          byte_no<=byte_no+1'b1;
          shift<=shift<<8;
          if(byte_no==7)busy<=0;
        end else bit_no<=bit_no+1'b1;
      end else tick<=tick+1'b1;
    end
  end
endmodule
`default_nettype wire
