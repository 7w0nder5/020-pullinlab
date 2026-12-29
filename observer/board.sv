`default_nettype none
// Standalone iCEBreaker replay. The observation clock is logical. UART
// stalls change the time between requests, never the distance allowance.
module observer_board(input wire CLK,output wire TX);
  reg [3:0] powerup=0;
  always @(posedge CLK)if(!powerup[3])powerup<=powerup+1'b1;
  wire reset=!powerup[3];
  reg [15:0] inputs[0:1023];
  initial $readmemh("replay.hex",inputs);
  reg [9:0] index;
  reg [15:0] item;
  reg issued,done,header_sent,busy;
  wire valid=header_sent&&!busy&&!issued&&!done;
  wire response,is_long,pair,divided;
  wire [1:0] status;
  wire [12:0] a,b,c,d;
  wire [12:0] width=(b-a)+(d-c);
  observer core(CLK,reset,valid,item[15],item[14],item[12:0],
    response,is_long,pair,status,a,b,c,d,divided);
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
        shift<=128'h504c32304f303031032001f400640002;
        header_sent<=1;
        busy<=1;
      end else if(valid)issued<=1;
      else if(response)begin
        shift<={6'd0,index,3'd0,item[12:0],8'd0,item[15:14],is_long,pair,divided,1'b0,status,
                3'd0,a,3'd0,b,3'd0,c,3'd0,d,3'd0,width};
        busy<=1;
        issued<=0;
        if(index==799)done<=1;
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
