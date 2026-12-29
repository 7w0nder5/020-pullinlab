`default_nettype none
// Replay exact duration comparisons and both integer products over the iCEBreaker UART.
module ratio_board(input wire CLK,output wire TX);
  reg [3:0] powerup=0;
  always @(posedge CLK)if(!powerup[3])powerup<=powerup+1'b1;
  wire reset=!powerup[3];
  reg [63:0] inputs[0:255];
  initial $readmemh("replay.hex",inputs);
  reg [7:0] index;
  reg [63:0] item;
  reg issued,done,header_sent,busy;
  wire valid=header_sent&&!busy&&!issued&&!done;
  wire response,ready;
  wire [2:0] status;
  wire [19:0] syndrome;
  wire [27:0] left,right;
  wire [47:0] fault=item[1:0]==1?48'h1:item[1:0]==2?48'h4001:item[1:0]==3?48'h00200000000b:48'h0;
  wire [13:0] total={1'b0,item[60:48]}+{8'b0,item[47:42]};
  ratio_core core(CLK,reset,valid,item[63:61],item[27:13],item[60:48],item[47:42],
    item[41:28],item[12:2],fault,ready,response,status,syndrome,left,right);
  reg [127:0] shift;
  reg [3:0] byte_no,bit_no,tick;
  reg tx_reg;
  assign TX=tx_reg;
  always @(posedge CLK)begin
    item<=inputs[index];
    if(reset)begin
      index<=0;
      issued<=0;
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
        shift<=128'h504c323052303031010000390010000e;
        header_sent<=1;
        busy<=1;
      end else if(valid&&ready)issued<=1;
      else if(response)begin
        shift<={index,1'b0,status,1'b0,item[63:61],1'd0,item[27:13],2'd0,total,
                2'd0,item[41:28],4'd0,left,4'd0,right};
        busy<=1;
        issued<=0;
        if(index==255)done<=1;
        else index<=index+1'b1;
      end
    end else begin
      if(tick==0)case(bit_no)
        0:tx_reg<=0;
        9:tx_reg<=1;
        default:tx_reg<=shift[119+bit_no];
      endcase
      if(tick==11)begin
        tick<=0;
        if(bit_no==9)begin
          bit_no<=0;
          byte_no<=byte_no+1'b1;
          shift<=shift<<8;
          if(byte_no==15)busy<=0;
        end else bit_no<=bit_no+1'b1;
      end else tick<=tick+1'b1;
    end
  end
endmodule
`default_nettype wire
