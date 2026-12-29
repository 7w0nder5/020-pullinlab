`default_nettype none
// Replay compressed pulse limits over the iCEBreaker UART.
module packed_board(input wire CLK,output wire TX);
  reg [3:0] powerup=0;
  always @(posedge CLK)if(!powerup[3])powerup<=powerup+1'b1;
  wire reset=!powerup[3];
  reg [31:0] inputs[0:511];
  initial $readmemh("replay.hex",inputs);
  reg [8:0] index;
  reg [31:0] item;
  reg issued,done,header_sent,busy;
  wire valid=header_sent&&!busy&&!issued&&!done;
  wire response,ready,rejected,proved;
  wire [14:0] limit;
  wire [4:0] latency;
  wire [9:0] address;
  wire [6:0] unused;
  wire invalid;
  packed_address split(item[31:29],item[28:15],item[14:0],address,unused,invalid);
  packed_core core(CLK,reset,valid,item[31:29],item[28:15],item[14:0],
    ready,response,rejected,limit,proved,latency);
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
        shift<=128'h504c3230503030310200000820010040;
        header_sent<=1;
        busy<=1;
      end else if(valid&&ready)issued<=1;
      else if(response)begin
        shift<={7'd0,index,13'd0,item[31:29],2'd0,item[28:15],1'd0,item[14:0],
                1'd0,limit,6'd0,address,11'd0,latency,14'd0,rejected,proved};
        busy<=1;
        issued<=0;
        if(index==511)done<=1;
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
