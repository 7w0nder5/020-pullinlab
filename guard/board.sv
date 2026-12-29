`default_nettype none
// Replay bound lookups and controlled memory faults over the iCEBreaker UART.
module guard_board(input wire CLK,output wire TX);
  reg [3:0] powerup=0;
  always @(posedge CLK)if(!powerup[3])powerup<=powerup+1'b1;
  wire reset=!powerup[3];
  reg [66:0] inputs[0:511];
  initial $readmemh("replay.hex",inputs);
  reg [8:0] index;
  reg [66:0] item;
  reg issued,done,header_sent,busy;
  wire valid=header_sent&&!busy&&!issued&&!done;
  wire response,odd,proved;
  wire [4:0] syndrome;
  wire [2:0] status;
  wire [13:0] limit;
  guard core(CLK,reset,valid,item[66:56],item[55:45],item[44:31],item[30:0],
    response,syndrome,odd,status,limit,proved);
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
        shift<=128'h504c3230473030310200058e001f0001;
        header_sent<=1;
        busy<=1;
      end else if(valid)issued<=1;
      else if(response)begin
        shift<={7'd0,index,5'd0,item[66:56],5'd0,item[55:45],2'd0,item[44:31],
                1'b0,item[30:0],2'd0,limit,6'd0,syndrome,odd,status,proved};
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
